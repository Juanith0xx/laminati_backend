import pool from "../config/database.js";

const normalizeDays = (
  value,
  fallback = 30
) => {
  const days =
    Number(value);

  if (
    !Number.isInteger(
      days
    ) ||
    days < 1
  ) {
    return fallback;
  }

  return Math.min(
    days,
    365
  );
};

export const getAnalyticsFeedback = async ({
  days = 30,
} = {}) => {
  const periodDays =
    normalizeDays(days);

  const [
    summaryResult,
    previousSummaryResult,
    distributionResult,
    commentsResult,
    trendResult,
    latestResult,
  ] =
    await Promise.all([
      pool.query(
        `
          SELECT
            COUNT(*)::int AS total,
            ROUND(
              AVG(
                NULLIF(
                  e.metadata->>'rating',
                  ''
                )::numeric
              ),
              2
            ) AS average_rating
          FROM analytics_events e
          JOIN analytics_sessions s
            ON s.id = e.session_id
          WHERE
            e.event_type = 'FEEDBACK'
            AND e.created_at >=
              NOW() -
              ($1::int * INTERVAL '1 day')
            AND s.is_suspected_bot = FALSE
            AND (e.metadata->>'rating') ~ '^[1-4]$'
        `,
        [
          periodDays,
        ]
      ),

      pool.query(
        `
          SELECT
            COUNT(*)::int AS total,
            ROUND(
              AVG(
                NULLIF(
                  e.metadata->>'rating',
                  ''
                )::numeric
              ),
              2
            ) AS average_rating
          FROM analytics_events e
          JOIN analytics_sessions s
            ON s.id = e.session_id
          WHERE
            e.event_type = 'FEEDBACK'
            AND e.created_at >=
              NOW() -
              (($1::int * 2) * INTERVAL '1 day')
            AND e.created_at <
              NOW() -
              ($1::int * INTERVAL '1 day')
            AND s.is_suspected_bot = FALSE
            AND (e.metadata->>'rating') ~ '^[1-4]$'
        `,
        [
          periodDays,
        ]
      ),

      pool.query(
        `
          SELECT
            (e.metadata->>'rating')::int AS rating,
            COUNT(*)::int AS count
          FROM analytics_events e
          JOIN analytics_sessions s
            ON s.id = e.session_id
          WHERE
            e.event_type = 'FEEDBACK'
            AND e.created_at >=
              NOW() -
              ($1::int * INTERVAL '1 day')
            AND s.is_suspected_bot = FALSE
            AND (e.metadata->>'rating') ~ '^[1-4]$'
          GROUP BY
            (e.metadata->>'rating')::int
          ORDER BY
            rating DESC
        `,
        [
          periodDays,
        ]
      ),

      pool.query(
        `
          SELECT
            e.id,
            e.page_path,
            e.metadata->>'rating' AS rating,
            NULLIF(
              TRIM(
                e.metadata->>'comment'
              ),
              ''
            ) AS comment,
            s.device_type,
            s.os_name,
            s.browser_name,
            s.country_code,
            s.region_code,
            s.city,
            s.commune,
            e.created_at
          FROM analytics_events e
          JOIN analytics_sessions s
            ON s.id = e.session_id
          WHERE
            e.event_type = 'FEEDBACK'
            AND e.created_at >=
              NOW() -
              ($1::int * INTERVAL '1 day')
            AND s.is_suspected_bot = FALSE
            AND (e.metadata->>'rating') ~ '^[1-4]$'
            AND NULLIF(
              TRIM(
                e.metadata->>'comment'
              ),
              ''
            ) IS NOT NULL
          ORDER BY
            e.created_at DESC
          LIMIT 100
        `,
        [
          periodDays,
        ]
      ),

      pool.query(
        `
          WITH day_series AS (
            SELECT
              generate_series(
                date_trunc(
                  'day',
                  NOW() AT TIME ZONE 'America/Santiago'
                ) -
                (($1::int - 1) * INTERVAL '1 day'),
                date_trunc(
                  'day',
                  NOW() AT TIME ZONE 'America/Santiago'
                ),
                INTERVAL '1 day'
              ) AS day
          ),
          feedback_by_day AS (
            SELECT
              date_trunc(
                'day',
                e.created_at AT TIME ZONE 'America/Santiago'
              ) AS day,
              COUNT(*)::int AS total,
              ROUND(
                AVG(
                  (e.metadata->>'rating')::numeric
                ),
                2
              ) AS average_rating
            FROM analytics_events e
            JOIN analytics_sessions s
              ON s.id = e.session_id
            WHERE
              e.event_type = 'FEEDBACK'
              AND e.created_at >=
                NOW() -
                ($1::int * INTERVAL '1 day')
              AND s.is_suspected_bot = FALSE
              AND (e.metadata->>'rating') ~ '^[1-4]$'
            GROUP BY
              date_trunc(
                'day',
                e.created_at AT TIME ZONE 'America/Santiago'
              )
          )
          SELECT
            ds.day::date AS date,
            COALESCE(
              f.total,
              0
            )::int AS total,
            f.average_rating
          FROM day_series ds
          LEFT JOIN feedback_by_day f
            ON f.day = ds.day
          ORDER BY
            ds.day ASC
        `,
        [
          periodDays,
        ]
      ),

      pool.query(
        `
          SELECT
            e.id,
            e.page_path,
            e.metadata->>'rating' AS rating,
            NULLIF(
              TRIM(
                e.metadata->>'comment'
              ),
              ''
            ) AS comment,
            s.device_type,
            s.os_name,
            s.browser_name,
            s.country_code,
            s.region_code,
            s.city,
            s.commune,
            e.created_at
          FROM analytics_events e
          JOIN analytics_sessions s
            ON s.id = e.session_id
          WHERE
            e.event_type = 'FEEDBACK'
            AND s.is_suspected_bot = FALSE
            AND (e.metadata->>'rating') ~ '^[1-4]$'
          ORDER BY
            e.created_at DESC
          LIMIT 1
        `
      ),
    ]);

  const summary =
    summaryResult
      .rows[0] || {
      total: 0,
      average_rating:
        null,
    };

  const previousSummary =
    previousSummaryResult
      .rows[0] || {
      total: 0,
      average_rating:
        null,
    };

  const currentTotal =
    Number(
      summary.total
    ) || 0;

  const previousTotal =
    Number(
      previousSummary.total
    ) || 0;

  const responseDelta =
    currentTotal -
    previousTotal;

  const responseChangePercent =
    previousTotal > 0
      ? Math.round(
          (responseDelta /
            previousTotal) *
            100
        )
      : null;

  return {
    days:
      periodDays,

    summary: {
      ...summary,
      previous_total:
        previousTotal,
      previous_average_rating:
        previousSummary.average_rating,
      response_delta:
        responseDelta,
      response_change_percent:
        responseChangePercent,
    },

    distribution:
      distributionResult.rows,

    trend:
      trendResult.rows,

    comments:
      commentsResult.rows,

    latest_feedback:
      latestResult
        .rows[0] ||
      null,
  };
};
