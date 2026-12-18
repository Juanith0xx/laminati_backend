import pool from "../config/database.js";

import {
  GetObjectCommand,
} from "@aws-sdk/client-s3";

import {
  storageClient,
  STORAGE_BUCKET,
} from "../config/storage.js";

import {
  resolveCustomerProductPrice,
} from "../services/customerPricing.service.js";

import {
  resolveProductPrice,
} from "../services/productPricing.service.js";

import {
  getProductImageSignedUrl,
} from "../services/productImageStorage.service.js";

/* =========================================

   CONFIGURACIÓN

========================================= */

const DEFAULT_PAGE = 1;

const DEFAULT_LIMIT = 24;

const MAX_LIMIT = 100;

const DEFAULT_SUGGESTIONS_LIMIT = 6;

const MAX_SUGGESTIONS_LIMIT = 10;

const MIN_SEARCH_LENGTH = 2;

const SORT_OPTIONS = {

  featured: `

    is_featured DESC,

    sort_order ASC,

    name ASC

  `,

  name_asc: `

    name ASC

  `,

  name_desc: `

    name DESC

  `,

  price_asc: `

    final_price ASC NULLS LAST,

    name ASC

  `,

  price_desc: `

    final_price DESC NULLS LAST,

    name ASC

  `,

  newest: `

    created_at DESC,

    name ASC

  `,

};

/* =========================================

   PARSEAR BOOLEAN

========================================= */

const parseBoolean = (value) => {

  if (value === undefined) {

    return null;

  }

  if (value === "true") {

    return true;

  }

  if (value === "false") {

    return false;

  }

  return undefined;

};

/* =========================================

   BODEGA WEB / STOCK ÚNICO

========================================= */

const getWebWarehouseId = () => {

  const warehouseId = Number.parseInt(

    process.env.RELBASE_DEFAULT_WAREHOUSE_ID,

    10

  );

  if (!Number.isSafeInteger(warehouseId) || warehouseId <= 0) {

    const error = new Error(

      "RELBASE_DEFAULT_WAREHOUSE_ID no se encuentra configurado correctamente"

    );

    error.code = "WEB_WAREHOUSE_NOT_CONFIGURED";

    throw error;

  }

  return warehouseId;

};

/* =========================================

   NORMALIZAR TEXTO DE BÚSQUEDA

========================================= */

const normalizeSearchText = (value) => {

  return String(value || "")

    .trim()

    .replace(/\s+/g, " ");

};

/* =========================================
   BÚSQUEDA COMERCIAL / TÉCNICA

   La búsqueda pública entiende términos habituales
   del cliente sin exigir que coincidan literalmente
   con el nombre italiano del producto.

   Ejemplos:
   - Formica negra -> Nero
   - Lámina blanca -> Bianco
   - Lámina negra mate -> Nero + Mate/Sei

   STRAT-, LAB- y MEG- se tratan por una ruta rápida
   de prefijo SKU y requieren permiso de Admin/Vendedor.
========================================= */

const TECHNICAL_PRODUCT_SEARCH_PATTERN =
  /^(STRAT|LAB|MEG)-/i;

const GENERIC_PRODUCT_SEARCH_TOKENS =
  new Set([
    "formica",
    "lamina",
    "laminas",
    "laminado",
    "laminados",
    "hpl",
  ]);

const PRODUCT_SEARCH_ALIASES = {
  negro: ["nero", "negro", "negra"],
  negra: ["nero", "negro", "negra"],
  blanco: ["bianco", "blanco", "blanca"],
  blanca: ["bianco", "blanco", "blanca"],
  gris: ["grigio", "gris"],
  grises: ["grigio", "gris"],
  mate: ["mate", "sei"],
  brillante: ["lucida", "brillante"],
  brillo: ["lucida", "brillo"],
  formica: ["hpl", "laminado", "laminados"],
  lamina: ["hpl", "laminado", "laminados"],
  laminas: ["hpl", "laminado", "laminados"],
  laminado: ["hpl", "laminado", "laminados"],
  laminados: ["hpl", "laminado", "laminados"],
  hpl: ["hpl", "laminado", "laminados"],
};

const SEARCH_DOCUMENT_SQL = `
  unaccent(
    LOWER(
      CONCAT_WS(
        ' ',
        COALESCE(name, ''),
        COALESCE(sku, ''),
        COALESCE(internal_code, ''),
        COALESCE(category, ''),
        COALESCE(brand, ''),
        COALESCE(collection, ''),
        COALESCE(color, ''),
        COALESCE(finish, ''),
        COALESCE(texture, ''),
        COALESCE(short_description, '')
      )
    )
  )
`;

const normalizeSearchToken = (value) =>
  String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

const isTechnicalProductSearch = (value) =>
  TECHNICAL_PRODUCT_SEARCH_PATTERN.test(
    normalizeSearchText(value)
  );

const buildSemanticSearchGroups = (value) => {
  const tokens = normalizeSearchToken(value)
    .split(/\s+/)
    .filter(Boolean);

  if (tokens.length === 0) {
    return [];
  }

  const meaningfulTokens = tokens.filter(
    (token) =>
      !GENERIC_PRODUCT_SEARCH_TOKENS.has(
        token
      )
  );

  const sourceTokens =
    meaningfulTokens.length > 0
      ? meaningfulTokens
      : tokens;

  return sourceTokens
    .slice(0, 5)
    .map((token) => {
      const alternatives =
        PRODUCT_SEARCH_ALIASES[token] ||
        [token];

      return [
        ...new Set(
          alternatives
            .map(normalizeSearchToken)
            .filter(Boolean)
        ),
      ].slice(0, 4);
    });
};

const appendSemanticSearchConditions = (
  groups,
  values
) => {
  if (!Array.isArray(groups) || groups.length === 0) {
    return "";
  }

  return groups
    .map((alternatives) => {
      const clauses = alternatives.map(
        (term) => {
          values.push(term);

          const parameter =
            `$${values.length}`;

          return `
            ${SEARCH_DOCUMENT_SQL}
              LIKE '%' ||
                unaccent(LOWER(${parameter})) ||
                '%'
          `;
        }
      );

      return `( ${clauses.join(" OR ")} )`;
    })
    .join(" AND ");
};

const getPrimarySemanticSearchTerm = (
  groups,
  fallback
) =>
  groups?.[0]?.[0] ||
  normalizeSearchText(fallback);


/* =========================================
   MEDIA PÚBLICA ESTABLE PARA SEO
========================================= */

const PRODUCT_IMAGE_VARIANTS = {
  thumbnail: "thumbnail_key",
  card: "card_key",
  detail: "detail_key",
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const getContentTypeFromKey = (key) => {
  const normalized =
    String(key || "").toLowerCase();

  if (normalized.endsWith(".webp")) {
    return "image/webp";
  }

  if (
    normalized.endsWith(".jpg") ||
    normalized.endsWith(".jpeg")
  ) {
    return "image/jpeg";
  }

  if (normalized.endsWith(".png")) {
    return "image/png";
  }

  if (normalized.endsWith(".avif")) {
    return "image/avif";
  }

  return "application/octet-stream";
};

/*
 * Endpoint público y estable para imágenes SEO.
 *
 * La URL nunca contiene credenciales ni firma S3:
 *   /api/products/media/:imageId/:variant
 *
 * Internamente se valida que la imagen pertenezca a un
 * producto público antes de obtener el objeto privado de
 * Railway Storage.
 */
export const getPublicProductImageMedia = async (
  req,
  res
) => {
  const imageId =
    String(req.params.imageId || "").trim();

  const variant =
    String(req.params.variant || "")
      .trim()
      .toLowerCase();

  if (!UUID_PATTERN.test(imageId)) {
    return res.status(400).json({
      success: false,
      message: "ID de imagen inválido",
    });
  }

  const keyColumn =
    PRODUCT_IMAGE_VARIANTS[variant];

  if (!keyColumn) {
    return res.status(400).json({
      success: false,
      message:
        "Variante de imagen inválida",
      allowed_variants:
        Object.keys(PRODUCT_IMAGE_VARIANTS),
    });
  }

  try {
    const result = await pool.query(
      `
        SELECT
          pi.id,
          pi.image_url,
          pi.storage_provider,
          pi.thumbnail_key,
          pi.card_key,
          pi.detail_key,
          p.id AS product_id,
          p.slug AS product_slug
        FROM product_images pi
        INNER JOIN products p
          ON p.id = pi.product_id
        WHERE pi.id = $1
          AND p.is_active = TRUE
          AND p.is_published = TRUE
          AND (
            p.allow_sale = TRUE
            OR p.commercial_mode = 'PROJECT_ONLY'
          )
        LIMIT 1
      `,
      [imageId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Imagen no encontrada",
      });
    }

    const image = result.rows[0];

    /*
     * Compatibilidad con imágenes antiguas que ya
     * poseen una URL pública externa estable.
     */
    if (
      image.storage_provider !== "RAILWAY"
    ) {
      const legacyUrl =
        String(image.image_url || "").trim();

      if (!legacyUrl) {
        return res.status(404).json({
          success: false,
          message:
            "La imagen no posee una fuente pública disponible",
        });
      }

      return res.redirect(302, legacyUrl);
    }

    const storageKey = image[keyColumn];

    if (!storageKey) {
      return res.status(404).json({
        success: false,
        message:
          "La variante solicitada no existe para esta imagen",
      });
    }

    const object =
      await storageClient.send(
        new GetObjectCommand({
          Bucket: STORAGE_BUCKET,
          Key: storageKey,
        })
      );

    res.setHeader(
      "Content-Type",
      object.ContentType ||
        getContentTypeFromKey(storageKey)
    );

    res.setHeader(
      "Cache-Control",
      "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400"
    );

    res.setHeader(
      "Content-Disposition",
      "inline"
    );

    if (object.ETag) {
      res.setHeader("ETag", object.ETag);
    }

    if (object.LastModified) {
      res.setHeader(
        "Last-Modified",
        new Date(
          object.LastModified
        ).toUTCString()
      );
    }

    if (
      Number.isFinite(
        Number(object.ContentLength)
      )
    ) {
      res.setHeader(
        "Content-Length",
        String(object.ContentLength)
      );
    }

    if (req.method === "HEAD") {
      if (
        typeof object.Body?.destroy ===
        "function"
      ) {
        object.Body.destroy();
      }

      return res.status(200).end();
    }

    if (
      object.Body &&
      typeof object.Body.pipe ===
        "function"
    ) {
      object.Body.on("error", (streamError) => {
        console.error(
          "Error transmitiendo imagen pública de producto:",
          streamError
        );

        if (!res.headersSent) {
          res.status(500).end();
        } else {
          res.destroy(streamError);
        }
      });

      return object.Body.pipe(res);
    }

    if (
      object.Body &&
      typeof object.Body.transformToByteArray ===
        "function"
    ) {
      const bytes =
        await object.Body.transformToByteArray();

      return res.status(200).send(
        Buffer.from(bytes)
      );
    }

    return res.status(500).json({
      success: false,
      message:
        "Railway Storage devolvió un cuerpo de imagen no compatible",
    });
  } catch (error) {
    const notFound =
      error?.name === "NoSuchKey" ||
      error?.name === "NotFound" ||
      error?.$metadata?.httpStatusCode === 404;

    if (notFound) {
      return res.status(404).json({
        success: false,
        message:
          "El archivo de imagen no existe en Storage",
      });
    }

    console.error(
      "Error obteniendo imagen pública estable:",
      {
        image_id: imageId,
        variant,
        error,
      }
    );

    return res.status(500).json({
      success: false,
      message:
        "No fue posible obtener la imagen",
    });
  }
};

/* =========================================
   RESOLVER IMAGEN PÚBLICA DE PRODUCTO
   - Railway Storage privado -> URL firmada
   - URL externa antigua -> compatibilidad
   - Nunca expone las keys privadas al frontend
========================================= */

const resolvePublicProductImage = async (image) => {

  const baseImage = {
    id: image.id,
    image_url: image.image_url || null,
    alt_text: image.alt_text || null,
    is_primary: image.is_primary === true,
    sort_order: image.sort_order,
    storage_provider:
      image.storage_provider || null,
    image_type:
      image.image_type || null,
  };

  /*
   * Compatibilidad con imágenes antiguas
   * almacenadas directamente mediante URL.
   */
  if (
    image.storage_provider !== "RAILWAY"
  ) {
    const legacyUrl =
      image.image_url || null;

    return {
      ...baseImage,
      thumbnail_url: legacyUrl,
      card_url: legacyUrl,
      detail_url: legacyUrl,
    };
  }

  try {
    const [
      thumbnailUrl,
      cardUrl,
      detailUrl,
    ] = await Promise.all([
      image.thumbnail_key
        ? getProductImageSignedUrl(
            image.thumbnail_key
          )
        : Promise.resolve(null),

      image.card_key
        ? getProductImageSignedUrl(
            image.card_key
          )
        : Promise.resolve(null),

      image.detail_key
        ? getProductImageSignedUrl(
            image.detail_key
          )
        : Promise.resolve(null),
    ]);

    return {
      ...baseImage,
      thumbnail_url:
        thumbnailUrl,
      card_url:
        cardUrl,
      detail_url:
        detailUrl,
    };
  } catch (error) {
    /*
     * Una falla generando la URL de una imagen
     * no debe botar todo el catálogo público.
     */
    console.error(
      "Error generando URLs públicas de imagen:",
      {
        image_id: image.id,
        product_id: image.product_id,
        error,
      }
    );

    return {
      ...baseImage,
      thumbnail_url: null,
      card_url: null,
      detail_url: null,
    };
  }

};

/* =========================================
   OBTENER IMÁGENES PÚBLICAS POR PRODUCTOS
========================================= */

const getPublicProductImagesMap = async (
  productIds
) => {

  if (
    !Array.isArray(productIds) ||
    productIds.length === 0
  ) {
    return new Map();
  }

  const result = await pool.query(
    `
      SELECT
        id,
        product_id,
        image_url,
        alt_text,
        is_primary,
        sort_order,
        storage_provider,
        image_type,
        thumbnail_key,
        card_key,
        detail_key,
        created_at
      FROM product_images
      WHERE product_id = ANY($1::uuid[])
      ORDER BY
        product_id ASC,
        is_primary DESC,
        sort_order ASC,
        created_at ASC
    `,
    [productIds]
  );

  const resolvedImages =
    await Promise.all(
      result.rows.map(
        (image) =>
          resolvePublicProductImage(
            image
          )
      )
    );

  const imagesMap =
    new Map();

  for (
    let index = 0;
    index < result.rows.length;
    index += 1
  ) {
    const productId =
      result.rows[index].product_id;

    if (
      !imagesMap.has(productId)
    ) {
      imagesMap.set(
        productId,
        []
      );
    }

    imagesMap
      .get(productId)
      .push(
        resolvedImages[index]
      );
  }

  return imagesMap;

};

/* =========================================
   ADJUNTAR IMÁGENES AL CATÁLOGO
========================================= */

const attachPublicImagesToProducts =
  async (products) => {

    if (
      !Array.isArray(products) ||
      products.length === 0
    ) {
      return [];
    }

    const productIds =
      products.map(
        (product) => product.id
      );

    const imagesMap =
      await getPublicProductImagesMap(
        productIds
      );

    return products.map(
      (product) => {

        const images =
          imagesMap.get(product.id) ||
          [];

        const primaryImage =
          images.find(
            (image) =>
              image.is_primary
          ) ||
          images[0] ||
          null;

        const secondaryImage =
          images.find(
            (image) =>
              image.id !==
              primaryImage?.id
          ) ||
          null;

        /*
         * primary_image_url se conserva para
         * no romper el frontend existente.
         *
         * Si la imagen está en Railway,
         * utilizamos la variante CARD.
         */
        const primaryImageUrl =
          primaryImage?.card_url ||
          product.primary_image_url ||
          null;

        const primaryImageAlt =
          primaryImage?.alt_text ||
          product.primary_image_alt ||
          null;

        return {
          ...product,

          primary_image_url:
            primaryImageUrl,

          primary_image_alt:
            primaryImageAlt,

          secondary_image_url:
            secondaryImage?.card_url ||
            null,

          primary_image:
            primaryImage,

          secondary_image:
            secondaryImage,
        };

      }
    );

  };

/* =========================================
   IMAGEN LIGERA PARA AUTOCOMPLETADO

   El buscador solo necesita una miniatura por producto.
   Evitamos generar thumbnail + card + detail para cada
   sugerencia, reduciendo trabajo de Storage y latencia.
========================================= */

const attachSearchSuggestionImages = async (
  products
) => {
  if (
    !Array.isArray(products) ||
    products.length === 0
  ) {
    return [];
  }

  const productIds = products.map(
    (product) => product.id
  );

  const result = await pool.query(
    `
      SELECT DISTINCT ON (product_id)
        id,
        product_id,
        image_url,
        alt_text,
        storage_provider,
        thumbnail_key,
        card_key,
        detail_key,
        is_primary,
        sort_order,
        created_at
      FROM product_images
      WHERE product_id = ANY($1::uuid[])
      ORDER BY
        product_id ASC,
        is_primary DESC,
        sort_order ASC,
        created_at ASC
    `,
    [productIds]
  );

  const imageEntries = await Promise.all(
    result.rows.map(async (image) => {
      if (
        image.storage_provider !==
        "RAILWAY"
      ) {
        return [
          image.product_id,
          {
            url: image.image_url || null,
            alt: image.alt_text || null,
          },
        ];
      }

      const storageKey =
        image.thumbnail_key ||
        image.card_key ||
        image.detail_key;

      if (!storageKey) {
        return [
          image.product_id,
          {
            url: null,
            alt: image.alt_text || null,
          },
        ];
      }

      try {
        const signedUrl =
          await getProductImageSignedUrl(
            storageKey
          );

        return [
          image.product_id,
          {
            url: signedUrl,
            alt: image.alt_text || null,
          },
        ];
      } catch (error) {
        console.error(
          "Error generando miniatura de búsqueda:",
          {
            image_id: image.id,
            product_id:
              image.product_id,
            error,
          }
        );

        return [
          image.product_id,
          {
            url: null,
            alt: image.alt_text || null,
          },
        ];
      }
    })
  );

  const imageMap = new Map(
    imageEntries
  );

  return products.map((product) => {
    const image =
      imageMap.get(product.id);

    return {
      ...product,
      primary_image_url:
        image?.url ||
        product.primary_image_url ||
        null,
      primary_image_alt:
        image?.alt ||
        product.primary_image_alt ||
        null,
    };
  });
};

/* =========================================

   LISTAR PRODUCTOS PÚBLICOS

========================================= */

export const getProducts = async (req, res) => {

  try {

    const warehouseId = getWebWarehouseId();

    const {

      category,

      brand,

      collection,

      abet_collection,

      finish,

      search,

      strat_code,

      featured,

      in_stock,

      sort = "featured",

    } = req.query;

    /* =========================================*

*       PAGINACIÓN*

*    ========================================= */

    const page = Math.max(

      Number.parseInt(req.query.page, 10) || DEFAULT_PAGE,

      1

    );

    const requestedLimit =

      Number.parseInt(req.query.limit, 10) || DEFAULT_LIMIT;

    const limit = Math.min(

      Math.max(requestedLimit, 1),

      MAX_LIMIT

    );

    const offset = (page - 1) * limit;

  /* =========================================*

*       VALIDAR BOOLEANOS*

*    ========================================= */

    const presaleOnly = req.query.presale === "true";
    const featuredValue = parseBoolean(featured);

    const inStockValue = parseBoolean(in_stock);

    if (

      featured !== undefined &&

      featuredValue === undefined

    ) {

      return res.status(400).json({

        success: false,

        message:

          "El parámetro featured debe ser true o false",

      });

    }

    if (

      in_stock !== undefined &&

      inStockValue === undefined

    ) {

      return res.status(400).json({

        success: false,

        message:

          "El parámetro in_stock debe ser true o false",

      });

    }

    /* =========================================*

*       VALIDAR ORDENAMIENTO*

*    ========================================= */

    if (!SORT_OPTIONS[sort]) {

      return res.status(400).json({

        success: false,

        message: "Ordenamiento no válido",

        allowed_sort: Object.keys(SORT_OPTIONS),

      });

    }

/* =========================================*

*       FILTROS BASE*

*    ========================================= */

    const conditions = [

      "is_active = TRUE",

      "is_published = TRUE",

      presaleOnly
        ? "EXISTS (SELECT 1 FROM products p WHERE p.id = web_catalog.id AND p.is_presale)"
        : `(
        allow_sale = TRUE
        OR commercial_mode = 'PROJECT_ONLY'
      )`,

    ];

    // $1 queda reservado para la bodega web configurada.*

    const values = [warehouseId];

    /* =========================================*

*       CATEGORÍA*

*    ========================================= */

    if (category) {

      values.push(category);

      conditions.push(

        `LOWER(category_slug) = LOWER($${values.length})`

      );

    }

    /* =========================================*

*       MARCA*

*    ========================================= */

    if (brand) {

      values.push(brand);

      conditions.push(

        `LOWER(brand_slug) = LOWER($${values.length})`

      );

    }

    /* =========================================*

*       COLECCIÓN*

*    ========================================= */

    if (collection) {

      values.push(collection);

      conditions.push(

        `LOWER(collection_slug) = LOWER($${values.length})`

      );

    }

    /* =========================================
       COLECCIÓN OFICIAL ABET

       Se mantiene separado de collection para no
       alterar las colecciones comerciales/legacy.
    ========================================= */

    if (abet_collection) {

      values.push(abet_collection);

      conditions.push(`
        EXISTS (
          SELECT 1
          FROM product_abet_collections pac
          JOIN abet_collections ac
            ON ac.id = pac.abet_collection_id
          WHERE pac.product_id = web_catalog.id
            AND ac.is_active = TRUE
            AND LOWER(ac.slug) = LOWER($${values.length})
        )
      `);

    }

    /* =========================================*

*       ACABADO*

*    ========================================= */

    if (finish) {

      values.push(finish);

      conditions.push(

        `LOWER(finish) = LOWER($${values.length})`

      );

    }

    /* =========================================*

*       PRODUCTOS DESTACADOS*

*    ========================================= */

    if (featuredValue !== null) {

      values.push(featuredValue);

      conditions.push(

        `is_featured = $${values.length}`

      );

    }

    /* =========================================*

*       STOCK DISPONIBLE*

*    ========================================= */

    if (inStockValue !== null) {

      if (inStockValue) {

        conditions.push(

          "warehouse_available_web > 0"

        );

      } else {

        conditions.push(

          "warehouse_available_web <= 0"

        );

      }

    }

    /* =========================================
       BÚSQUEDA

       PÚBLICA:
       - Nombre / categoría / marca / colección
       - Color / acabado / textura
       - SKU web / código interno
       - Sinónimos comerciales en español

       TÉCNICA:
       - STRAT- / LAB- / MEG-
       - Solo Admin y Vendedor
       - Usa prefijo SKU directo para evitar búsquedas
         amplias y mantener baja latencia
    ========================================= */

    const normalizedSearch =
      normalizeSearchText(search);

    const technicalSearch =
      isTechnicalProductSearch(
        normalizedSearch
      );

    const technicalSearchAllowed =
      req.productSearchAccess?.allowed ===
      true;

    if (
      technicalSearch &&
      !technicalSearchAllowed
    ) {
      return res.status(200).json({
        success: true,
        pagination: {
          page,
          limit,
          total: 0,
          total_pages: 0,
          has_next_page: false,
          has_previous_page:
            page > 1,
        },
        filters: {
          category: category || null,
          brand: brand || null,
          collection:
            collection || null,
          abet_collection:
            abet_collection || null,
          finish: finish || null,
          search:
            normalizedSearch || null,
          featured:
            featuredValue === null
              ? null
              : featuredValue,
          in_stock:
            inStockValue === null
              ? null
              : inStockValue,
          sort,
        },
        products: [],
      });
    }

    // Búsqueda pública por código para Cubiertas/STRATIFICATO únicamente.
    // No amplía los permisos de la búsqueda técnica STRAT-/LAB-/MEG-.
    if (strat_code !== undefined && strat_code !== "") {
      const numericCode = String(strat_code).trim();
      if (
        !/^[0-9]{1,6}$/.test(numericCode) ||
        String(category || "").toLowerCase() !== "stratificato" ||
        String(brand || "").toLowerCase() !== "abet-laminati"
      ) {
        return res.status(400).json({
          success: false,
          message: "Código STRATIFICATO o filtros no válidos",
        });
      }

      values.push(`STRAT-${numericCode}`);
      conditions.push(`LOWER(COALESCE(sku, '')) = LOWER($${values.length})`);
    }

    if (normalizedSearch) {
      if (technicalSearch) {
        values.push(normalizedSearch);

        const searchParameter =
          `$${values.length}`;

        conditions.push(`
          LOWER(COALESCE(sku, ''))
            LIKE LOWER(${searchParameter}) || '%'
        `);
      } else {
        const semanticGroups =
          buildSemanticSearchGroups(
            normalizedSearch
          );

        const semanticCondition =
          appendSemanticSearchConditions(
            semanticGroups,
            values
          );

        if (semanticCondition) {
          conditions.push(
            semanticCondition
          );
        }
      }
    }

    const whereClause =

      conditions.join(" AND ");

    /* =========================================*

*       CONTAR RESULTADOS*

*    ========================================= */

    const countResult = await pool.query(

      `

        WITH web_catalog AS (

          SELECT

            v.*,

            GREATEST(

              COALESCE(i.stock_quantity, 0)

              - COALESCE(i.reserved_quantity, 0)

              - COALESCE(i.safety_stock, 0)

              - COALESCE(ar.active_reserved, 0),

              0

            ) AS warehouse_available_web

          FROM vw_product_catalog v

          LEFT JOIN inventory i

            ON i.product_id = v.id

           AND i.relbase_warehouse_id = $1

          LEFT JOIN LATERAL (

            SELECT

              COALESCE(

                SUM(ir.quantity),

                0

              ) AS active_reserved

            FROM inventory_reservations ir

            WHERE ir.inventory_id = i.id

              AND ir.status = 'ACTIVE'

              AND (

                ir.expires_at IS NULL

                OR ir.expires_at > NOW()

              )

          ) ar ON TRUE

        )

        SELECT

          COUNT(*) AS total

        FROM web_catalog

        WHERE ${whereClause}

      `,

      values

    );

    const total =

      Number(countResult.rows[0].total);

    const totalPages =

      total === 0

        ? 0

        : Math.ceil(total / limit);

    /* =========================================*

*       CONSULTAR PRODUCTOS*

*    ========================================= */

    const queryValues = [...values];

    queryValues.push(limit);

    const limitParameter =

      `$${queryValues.length}`;

    queryValues.push(offset);

    const offsetParameter =

      `$${queryValues.length}`;

    const result = await pool.query(

      `

        WITH web_catalog AS (

          SELECT

            v.*,

            GREATEST(

              COALESCE(i.stock_quantity, 0)

              - COALESCE(i.reserved_quantity, 0)

              - COALESCE(i.safety_stock, 0)

              - COALESCE(ar.active_reserved, 0),

              0

            ) AS warehouse_available_web

          FROM vw_product_catalog v

          LEFT JOIN inventory i

            ON i.product_id = v.id

           AND i.relbase_warehouse_id = $1

          LEFT JOIN LATERAL (

            SELECT

              COALESCE(

                SUM(ir.quantity),

                0

              ) AS active_reserved

            FROM inventory_reservations ir

            WHERE ir.inventory_id = i.id

              AND ir.status = 'ACTIVE'

              AND (

                ir.expires_at IS NULL

                OR ir.expires_at > NOW()

              )

          ) ar ON TRUE

        )

        SELECT

          id,

          sku,

          internal_code,

          name,

          slug,

          short_description,

          category_id,

          category,

          category_slug,

          brand_id,

          brand,

          brand_slug,

          collection_id,

          collection,

          collection_slug,

          color,

          finish,

          texture,

          width_mm,

          height_mm,

          thickness_mm,

          weight_kg,

          base_price,

          promotional_price,

          final_price,

          has_promotion,

          has_quantity_promotion,

          quantity_tiers,

          active_promotions,

          COALESCE(
            jsonb_array_length(
              active_promotions
            ),
            0
          ) AS promotion_count,

          commercial_mode,
          project_family_id,
          project_family_code,
          project_family_name,
          project_application,
          project_default_core,
          project_family_description,
          project_formats,
          project_finishes,
          project_thicknesses,
          project_documents,

          warehouse_available_web

            AS available_web,

          CASE

            WHEN warehouse_available_web > 0

              THEN TRUE

            ELSE FALSE

          END AS in_stock,

          primary_image_url,

          primary_image_alt,

          is_featured
          ${presaleOnly ? `, allow_sale,
            (SELECT p.presale_estimated_arrival::text FROM products p WHERE p.id = web_catalog.id)
              AS presale_estimated_arrival` : ""}

        FROM web_catalog

        WHERE ${whereClause}

        ORDER BY ${SORT_OPTIONS[sort]}

        LIMIT ${limitParameter}

        OFFSET ${offsetParameter}

      `,

      queryValues

    );

    const products =
      await attachPublicImagesToProducts(
        result.rows
      );

    return res.status(200).json({

      success: true,

      pagination: {

        page,

        limit,

        total,

        total_pages: totalPages,

        has_next_page:

          page < totalPages,

        has_previous_page:

          page > 1,

      },

      filters: {

        category: category || null,

        brand: brand || null,

        collection: collection || null,

        abet_collection:
          abet_collection || null,

        finish: finish || null,

        search:

          normalizedSearch || null,

        featured:

          featuredValue === null

            ? null

            : featuredValue,

        in_stock:

          inStockValue === null

            ? null

            : inStockValue,

        sort,

      },

      products,

    });

  } catch (error) {

    console.error(

      "Error obteniendo productos:",

      error

    );

    return res.status(500).json({

      success: false,

      message:

        "No fue posible obtener los productos",

    });

  }

};

/* =========================================

   AUTOCOMPLETADO / SUGERENCIAS DE BÚSQUEDA

   GET:

   /api/products/search/suggestions?q=ac&limit=6

   BUSCA POR:

   - Nombre

   - SKU

   - Código interno

   CARACTERÍSTICAS:

   - Ignora tildes

   - Ignora mayúsculas/minúsculas

   - Prioriza coincidencias exactas

   - Prioriza coincidencias al inicio

   - Solo productos públicos

   - Respeta bodega web

   - Devuelve máximo 10 resultados

========================================= */

export const getProductSearchSuggestions = async (

  req,

  res

) => {

  try {

    const warehouseId =
      getWebWarehouseId();

    const query =
      normalizeSearchText(req.query.q);

    const requestedLimit =
      Number.parseInt(
        req.query.limit,
        10
      ) || DEFAULT_SUGGESTIONS_LIMIT;

    const limit = Math.min(
      Math.max(requestedLimit, 1),
      MAX_SUGGESTIONS_LIMIT
    );

    if (
      query.length <
      MIN_SEARCH_LENGTH
    ) {
      return res.status(200).json({
        success: true,
        query,
        minimum_characters:
          MIN_SEARCH_LENGTH,
        suggestions: [],
      });
    }

    const technicalSearch =
      isTechnicalProductSearch(query);

    const technicalSearchAllowed =
      req.productSearchAccess?.allowed ===
      true;

    /*
     * Un visitante público que pruebe STRAT-/LAB-/MEG-
     * obtiene respuesta inmediata sin recorrer catálogo,
     * inventario ni Storage.
     */
    if (
      technicalSearch &&
      !technicalSearchAllowed
    ) {
      return res.status(200).json({
        success: true,
        query,
        minimum_characters:
          MIN_SEARCH_LENGTH,
        count: 0,
        suggestions: [],
      });
    }

    const values = [warehouseId];

    let searchCondition = "";
    let rankTerm = query;

    if (technicalSearch) {
      values.push(query);

      const parameter =
        `$${values.length}`;

      searchCondition = `
        LOWER(COALESCE(sku, ''))
          LIKE LOWER(${parameter}) || '%'
      `;
    } else {
      const semanticGroups =
        buildSemanticSearchGroups(query);

      searchCondition =
        appendSemanticSearchConditions(
          semanticGroups,
          values
        );

      rankTerm =
        getPrimarySemanticSearchTerm(
          semanticGroups,
          query
        );
    }

    values.push(rankTerm);
    const rankParameter =
      `$${values.length}`;

    values.push(limit);
    const limitParameter =
      `$${values.length}`;

    const visibilityCondition =
      technicalSearch &&
      technicalSearchAllowed
        ? `(
            v.allow_sale = TRUE
            OR v.commercial_mode = 'PROJECT_ONLY'
          )`
        : "v.allow_sale = TRUE";

    const result = await pool.query(
      `
        WITH web_catalog AS (
          SELECT
            v.*,
            GREATEST(
              COALESCE(i.stock_quantity, 0)
              - COALESCE(i.reserved_quantity, 0)
              - COALESCE(i.safety_stock, 0)
              - COALESCE(ar.active_reserved, 0),
              0
            ) AS warehouse_available_web
          FROM vw_product_catalog v
          LEFT JOIN inventory i
            ON i.product_id = v.id
           AND i.relbase_warehouse_id = $1
          LEFT JOIN LATERAL (
            SELECT
              COALESCE(
                SUM(ir.quantity),
                0
              ) AS active_reserved
            FROM inventory_reservations ir
            WHERE ir.inventory_id = i.id
              AND ir.status = 'ACTIVE'
              AND (
                ir.expires_at IS NULL
                OR ir.expires_at > NOW()
              )
          ) ar ON TRUE
          WHERE v.is_active = TRUE
            AND v.is_published = TRUE
            AND ${visibilityCondition}
        ),
        ranked_products AS (
          SELECT
            id,
            sku,
            internal_code,
            name,
            slug,
            category,
            brand,
            collection,
            base_price,
            promotional_price,
            final_price,
            has_promotion,
            commercial_mode,
            warehouse_available_web
              AS available_web,
            CASE
              WHEN warehouse_available_web > 0
                THEN TRUE
              ELSE FALSE
            END AS in_stock,
            primary_image_url,
            primary_image_alt,
            CASE
              WHEN LOWER(COALESCE(sku, '')) =
                   LOWER(${rankParameter})
                THEN 0
              WHEN LOWER(COALESCE(internal_code, '')) =
                   LOWER(${rankParameter})
                THEN 1
              WHEN unaccent(LOWER(COALESCE(name, ''))) =
                   unaccent(LOWER(${rankParameter}))
                THEN 2
              WHEN unaccent(LOWER(COALESCE(name, ''))) LIKE
                   unaccent(LOWER(${rankParameter})) || '%'
                THEN 3
              WHEN LOWER(COALESCE(sku, '')) LIKE
                   LOWER(${rankParameter}) || '%'
                THEN 4
              WHEN unaccent(LOWER(COALESCE(name, ''))) LIKE
                   '%' || unaccent(LOWER(${rankParameter})) || '%'
                THEN 5
              ELSE 6
            END AS search_rank
          FROM web_catalog
          WHERE ${searchCondition}
        )
        SELECT
          id,
          sku,
          internal_code,
          name,
          slug,
          category,
          brand,
          collection,
          base_price,
          promotional_price,
          final_price,
          has_promotion,
          commercial_mode,
          available_web,
          in_stock,
          primary_image_url,
          primary_image_alt
        FROM ranked_products
        ORDER BY
          search_rank ASC,
          in_stock DESC,
          name ASC
        LIMIT ${limitParameter}
      `,
      values
    );

    const suggestions =
      await attachSearchSuggestionImages(
        result.rows
      );

    return res.status(200).json({
      success: true,
      query,
      minimum_characters:
        MIN_SEARCH_LENGTH,
      count: result.rows.length,
      suggestions,
    });

  } catch (error) {

    console.error(
      "Error obteniendo sugerencias de productos:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "No fue posible buscar productos",
      code:
        "PRODUCT_SEARCH_SUGGESTIONS_ERROR",
    });

  }

};

/* =========================================

   OBTENER PRODUCTO POR SLUG

========================================= */

export const getProductBySlug = async (

  req,

  res

) => {

  try {

    const warehouseId =

      getWebWarehouseId();

    const { slug } = req.params;

    const result = await pool.query(

      `

        WITH web_catalog AS (

          SELECT

            v.*,
            p.is_presale,
            CASE WHEN p.is_presale THEN p.presale_estimated_arrival::text END AS presale_estimated_arrival,

            GREATEST(

              COALESCE(i.stock_quantity, 0)

              - COALESCE(i.reserved_quantity, 0)

              - COALESCE(i.safety_stock, 0)

              - COALESCE(ar.active_reserved, 0),

              0

            ) AS warehouse_available_web

          FROM vw_product_catalog v
          JOIN products p ON p.id = v.id

          LEFT JOIN inventory i

            ON i.product_id = v.id

           AND i.relbase_warehouse_id = $2

          LEFT JOIN LATERAL (

            SELECT

              COALESCE(

                SUM(ir.quantity),

                0

              ) AS active_reserved

            FROM inventory_reservations ir

            WHERE ir.inventory_id = i.id

              AND ir.status = 'ACTIVE'

              AND (

                ir.expires_at IS NULL

                OR ir.expires_at > NOW()

              )

          ) ar ON TRUE

        )

        SELECT

          id,

          sku,

          internal_code,

          name,

          slug,

          short_description,

          description,

          category_id,

          category,

          category_slug,

          brand_id,

          brand,

          brand_slug,

          collection_id,

          collection,

          collection_slug,

          color,

          finish,

          texture,

          width_mm,

          height_mm,

          thickness_mm,

          weight_kg,

          base_price,

          tax_rate,

          promotion_id,

          promotion_name,

          promotion_type,

          promotional_price,

          promotion_starts_at,

          promotion_ends_at,

          final_price,

          has_promotion,

          has_quantity_promotion,

          quantity_tiers,

          active_promotions,

          commercial_mode,
          project_family_id,
          project_family_code,
          project_family_name,
          project_application,
          project_default_core,
          project_family_description,
          project_formats,
          project_finishes,
          project_thicknesses,
          project_documents,

          warehouse_available_web

            AS available_web,

          CASE

            WHEN warehouse_available_web > 0

              THEN TRUE

            ELSE FALSE

          END AS in_stock,

          primary_image_url,

          primary_image_alt,

          meta_title,

          meta_description,

          canonical_url,

          og_title,

          og_description,

          og_image_url,

          robots_index,

          robots_follow,

          is_featured,
          is_presale,
          presale_estimated_arrival,

          created_at,

          updated_at

        FROM web_catalog

        WHERE LOWER(slug) = LOWER($1)

          AND is_active = TRUE

          AND is_published = TRUE

          AND (
            allow_sale = TRUE
            OR commercial_mode = 'PROJECT_ONLY'
          )

        LIMIT 1

      `,

      [

        slug,

        warehouseId,

      ]

    );

    if (result.rowCount === 0) {

      return res.status(404).json({

        success: false,

        message:

          "Producto no encontrado",

      });

    }

    const product =

      result.rows[0];

    /*
     * FASE 2 · MULTIPLES PROMOCIONES
     *
     * `active_promotions` contiene todas las promociones
     * públicas activas/vigentes del producto.
     *
     * `public_pricing` entrega además la resolución real
     * del motor para cantidad 1, sin reemplazar todavía
     * los campos legacy de promoción que consume el
     * frontend actual. En la Fase 3 el detalle público
     * pasará a usar estas nuevas estructuras.
     */
    const publicPricing =
      product.commercial_mode ===
        "PROJECT_ONLY"
        ? null
        : await resolveProductPrice({
            productId:
              product.id,
            quantity:
              1,
          });

    const imagesResult =

      await pool.query(

        `

          SELECT

            id,

            product_id,

            image_url,

            alt_text,

            is_primary,

            sort_order,

            storage_provider,

            image_type,

            thumbnail_key,

            card_key,

            detail_key,

            created_at

          FROM product_images

          WHERE product_id = $1

          ORDER BY

            is_primary DESC,

            sort_order ASC,

            created_at ASC

        `,

        [product.id]

      );

    const images =
      await Promise.all(
        imagesResult.rows.map(
          (image) =>
            resolvePublicProductImage(
              image
            )
        )
      );

    const primaryImage =
      images.find(
        (image) =>
          image.is_primary
      ) ||
      images[0] ||
      null;

    const secondaryImage =
      images.find(
        (image) =>
          image.id !==
          primaryImage?.id
      ) ||
      null;

    return res.status(200).json({

      success: true,

      product: {

        ...product,

        /*
         * Nuevas estructuras para soportar varias
         * promociones simultáneas sin romper el
         * contrato anterior.
         */
        active_promotions:
          Array.isArray(
            product.active_promotions
          )
            ? product.active_promotions
            : [],

        promotion_count:
          Array.isArray(
            product.active_promotions
          )
            ? product.active_promotions.length
            : 0,

        public_pricing:
          publicPricing,

        /*
         * Compatibilidad inmediata con
         * el frontend existente.
         */
        primary_image_url:
          primaryImage?.card_url ||
          product.primary_image_url ||
          null,

        primary_image_alt:
          primaryImage?.alt_text ||
          product.primary_image_alt ||
          null,

        secondary_image_url:
          secondaryImage?.card_url ||
          null,

        primary_image:
          primaryImage,

        secondary_image:
          secondaryImage,

        images,

      },

    });

  } catch (error) {

    console.error(

      "Error obteniendo producto:",

      error

    );

    return res.status(500).json({

      success: false,

      message:

        "No fue posible obtener el producto",

    });

  }

};

/* =========================================
   PRECIO PERSONALIZADO DEL CLIENTE

   Ruta protegida. No modifica el catálogo
   público; sólo devuelve el precio comercial
   aplicable al usuario autenticado.
========================================= */
export const getCustomerProductPrice = async (
  req,
  res
) => {
  try {
    const userId =
      req.user?.id || null;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message:
          "Debes iniciar sesión para consultar tu precio personalizado",
        code:
          "CUSTOMER_PRICING_AUTH_REQUIRED",
      });
    }

    const productId =
      String(
        req.params?.productId ||
        ""
      ).trim();

    if (!productId) {
      return res.status(400).json({
        success: false,
        message:
          "El producto es obligatorio",
        code:
          "CUSTOMER_PRICING_PRODUCT_REQUIRED",
      });
    }

    const quantity =
      req.query?.quantity === undefined
        ? 1
        : Number(req.query.quantity);

    const productResult =
      await pool.query(
        `
          SELECT
            v.id AS product_id,
            v.sku,
            v.collection_id,
            v.base_price,
            v.promotional_price,
            v.final_price,
            v.has_promotion
          FROM vw_product_catalog v
          WHERE v.id::text = $1
            AND v.is_active = TRUE
            AND v.is_published = TRUE
            AND v.allow_sale = TRUE
          LIMIT 1
        `,
        [
          productId,
        ]
      );

    if (
      productResult.rowCount === 0
    ) {
      return res.status(404).json({
        success: false,
        message:
          "Producto no encontrado",
        code:
          "CUSTOMER_PRICING_PRODUCT_NOT_FOUND",
      });
    }

    const pricing =
      await resolveCustomerProductPrice({
        userId,
        product:
          productResult.rows[0],
        quantity,
      });

    return res.status(200).json({
      success: true,
      pricing,
    });
  } catch (error) {
    console.error(
      "Error obteniendo precio personalizado:",
      error
    );

    return res
      .status(
        Number(error?.status) ||
        500
      )
      .json({
        success: false,
        message:
          error?.message ||
          "No fue posible obtener el precio personalizado",
        code:
          error?.code ||
          "CUSTOMER_PRICING_ERROR",
      });
  }
};

