import { z } from "zod";
import { tokenId } from "./common.js";
import { CreateCapabilityTokenSchema } from "../contracts/live-activity.contract.js";

export { CreateCapabilityTokenSchema };

export const RevokeTokenSchema = z.object({
  tokenId,
});

export const ValidateTokenSchema = z.object({
  authorization: z
    .string()
    .regex(/^Bearer\s[A-Za-z0-9-_=]+\.[A-Za-z0-9-_=]+\.?[A-Za-z0-9-_.+/=]*$/),
});
