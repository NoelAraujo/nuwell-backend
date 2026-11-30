import { Router } from "express";
import { checkBandwidthQuota } from "../middleware/checkBandwidthQuota.js";
import { AssetController } from "../controllers/AssetController.js";

/**
 * Serves cached ML/WASM models used by the curve extractor in the new frontend.
 * Ensures Cross-Origin-Resource-Policy for browser WebAssembly COEP compatibility.
 */
export function createAssetRouter({ downloadService } = {}) {
  const router = Router();
  const controller = new AssetController({ downloadService });

  // The frontend is served cross-origin isolated (`Cross-Origin-Embedder-Policy: require-corp`
  // so the curve extractor can use multi-threaded WASM). Without this header, every fetch
  // for a model fails with ERR_BLOCKED_BY_RESPONSE.
  router.use((_req, res, next) => {
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    next();
  });

  router.get(
    "/model/imgly/:filename",
    checkBandwidthQuota(),
    controller.serveImglyModel,
  );

  router.get(
    "/model/:filename",
    checkBandwidthQuota(),
    controller.serveGeneralModel,
  );

  return router;
}

export default createAssetRouter;
