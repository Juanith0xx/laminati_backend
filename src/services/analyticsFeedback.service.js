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
    distributionResult,
    commentsResult,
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
    ]);

  return {
    days:
      periodDays,

    summary:
      summaryResult
        .rows[0] || {
        total: 0,
        average_rating:
          null,
      },

    distribution:
      distributionResult.rows,

    comments:
      commentsResult.rows,
  };
};
