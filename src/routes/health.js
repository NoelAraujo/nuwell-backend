import { Router } from "express";
import { HealthController } from "../controllers/HealthController.js";

const router = Router();
const controller = new HealthController();

router.get("/", controller.check);

export default router;
