import {
  getAnalyticsFeedback,
} from "../services/analyticsFeedback.service.js";

export const getAnalyticsFeedbackController = async (
  req,
  res,
  next
) => {
  try {
    const data =
      await getAnalyticsFeedback(
        {
          days:
            req.query.days,
        }
      );

    return res
      .status(200)
      .json({
        success: true,
        data,
      });
  } catch (error) {
    return next(error);
  }
};
