import { assertValidRut } from "../utils/rut.utils.js";

function invalid(message) {
  throw Object.assign(new Error(message), { status: 400, code: "INVALID_PICKUP_AUTHORIZATION" });
}

export function normalizePickupAuthorization(input) {
  if (input == null) return null;
  const { kind } = input;
  if (kind === "SELF") return { kind };
  if (!["THIRD_PARTY", "CARRIER"].includes(kind)) invalid("Tipo de retiro inválido.");
  const text = value => typeof value === "string" ? value.trim() : "";
  const full_name = text(input.full_name);
  const phone = text(input.phone).replace(/[\s()-]/g, "");
  const email = text(input.email);
  const rawRut = text(input.rut);
  if (full_name.length < 3 || full_name.length > 150) invalid("Indica el nombre completo de quien retira.");
  if (!/^[\d.\s-]+[\dkK]$/.test(rawRut)) invalid("RUT del autorizado inválido.");
  const rut = assertValidRut(rawRut, {fieldName: "RUT del autorizado"}).formatted;
  if (!/^\+?\d{8,15}$/.test(phone)) invalid("Teléfono del autorizado inválido.");
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) invalid("Correo del autorizado inválido.");
  return { kind, full_name, rut, phone, email: email || null };
}

export async function savePickupAuthorization(client, orderId, auth) {
  if (!auth) return;
  await client.query(
    `INSERT INTO order_pickup_authorizations (order_id, kind, full_name, rut, phone, email)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [orderId, auth.kind, auth.full_name, auth.rut, auth.phone, auth.email]
  );
}
