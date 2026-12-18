import { Router } from "express";

import {
  getCatalogFilters,
  getCatalogNavigation,
  getPresaleAvailability,
} from "../controllers/catalog.controller.js";

const router = Router();

router.get(
  "/filters",
  getCatalogFilters
);

router.get(
  "/navigation",
  getCatalogNavigation
);

router.get("/presale-availability", getPresaleAvailability);

export default router;
