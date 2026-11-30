// Tests for the central `localasset://` reference module.
//
// O ponto crítico é manter `LOCAL_ASSET_REF.source` byte-a-byte igual à regex
// do sanitizador em `parsers/formats/shared/util.js:52` (este byte lock evita
// que o "Imagem não encontrada" volte). Os demais testes cobrem os utilitários
// exportados e os três formatos aceitos.

import {
  LOCAL_ASSET_PREFIX,
  LOCAL_ASSET_REF,
  LOCAL_ASSET_UUID,
  LOCAL_ASSET_UUID_ONLY,
  buildCropRef,
  extractLocalAssetId,
  forEachLocalAssetRef,
  hasLocalAssetPrefix,
  isLocalAssetRef,
  parseCropRef,
} from "../contracts/localasset-ref.js";

// UUID v4 fixo, usado em todos os testes abaixo.
const SAMPLE_UUID = "11111111-1111-4111-8111-111111111111";
const SAMPLE_REF = `localasset://${SAMPLE_UUID}`;
const SAMPLE_CROP = "0_105_0_29";
const SAMPLE_CROP_REF = `${SAMPLE_REF}/crop/${SAMPLE_CROP}`;
const SAMPLE_LEGACY = "localasset://images/logo.png";

// Source da regex CANÔNICA, copiada literalmente de `util.js:52`. Bloquear
// bytes garante que o sanitizador e este módulo vão (ou vão deixar de) casar
// as mesmas strings.
const EXPECTED_REF_SOURCE =
  "^localasset:\\/\\/(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:\\/crop\\/-?\\d+_-?\\d+_-?\\d+_-?\\d+)?|[a-z0-9_-]+\\/[a-z0-9._-]+)$";

describe("contracts/localasset-ref", () => {
  describe("byte-identity with the sanitizer regex", () => {
    it("LOCAL_ASSET_REF.source matches util.js:52 literally", () => {
      expect(LOCAL_ASSET_REF.source).toBe(EXPECTED_REF_SOURCE);
    });

    it("LOCAL_ASSET_REF.flags is 'i' (case-insensitive)", () => {
      expect(LOCAL_ASSET_REF.flags).toBe("i");
    });

    it("LOCAL_ASSET_UUID string fragment is exposed for future composition", () => {
      expect(LOCAL_ASSET_UUID).toBe(
        "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}",
      );
    });
  });

  describe("isLocalAssetRef — three canonical shapes", () => {
    it("accepts the bare uuid form", () => {
      expect(isLocalAssetRef(SAMPLE_REF)).toBe(true);
    });

    it("accepts the crop form (uuid/crop/<l>_<t>_<r>_<b>)", () => {
      expect(isLocalAssetRef(SAMPLE_CROP_REF)).toBe(true);
    });

    it("accepts the legacy folder/file form", () => {
      expect(isLocalAssetRef(SAMPLE_LEGACY)).toBe(true);
    });

    it("accepts uppercase mixed-case scheme", () => {
      expect(isLocalAssetRef(`LOCALASSET://${SAMPLE_UUID.toUpperCase()}`)).toBe(
        true,
      );
      expect(isLocalAssetRef(`LocalAsset://${SAMPLE_UUID.toUpperCase()}`)).toBe(
        true,
      );
    });

    it("rejects the bare prefix with no body (the original bug)", () => {
      // Era exatamente este o caso que caía em `#` antes do sanitizer ganhar
      // a regex canônica de 3 formas: o esquema aparecia mas o corpo era
      // vazio/estranho, então virava "Imagem não encontrada".
      expect(isLocalAssetRef("localasset:")).toBe(false);
      expect(isLocalAssetRef("localasset://")).toBe(false);
      expect(isLocalAssetRef("localasset:// ")).toBe(false);
    });

    it("rejects a uuid with a query string", () => {
      expect(isLocalAssetRef(`${SAMPLE_REF}?x=1`)).toBe(false);
    });

    it("rejects completely different schemes", () => {
      expect(isLocalAssetRef(`https://example.com/${SAMPLE_UUID}`)).toBe(false);
      expect(isLocalAssetRef("javascript:alert(1)")).toBe(false);
      expect(isLocalAssetRef("")).toBe(false);
      expect(isLocalAssetRef(null)).toBe(false);
      expect(isLocalAssetRef(undefined)).toBe(false);
    });

    it("trims whitespace before validating", () => {
      expect(isLocalAssetRef(`  ${SAMPLE_REF}  `)).toBe(true);
    });
  });

  describe("hasLocalAssetPrefix", () => {
    it("accepts anything starting with localasset://", () => {
      expect(hasLocalAssetPrefix(SAMPLE_REF)).toBe(true);
      expect(hasLocalAssetPrefix(SAMPLE_CROP_REF)).toBe(true);
      expect(hasLocalAssetPrefix("localasset://qualquer-coisa")).toBe(true);
      expect(hasLocalAssetPrefix("LOCALASSET://XYZ")).toBe(true);
    });

    it("rejects other schemes", () => {
      expect(hasLocalAssetPrefix("data:image/png;base64,AAAA")).toBe(false);
      expect(hasLocalAssetPrefix("https://example.com/img.png")).toBe(false);
      expect(hasLocalAssetPrefix("")).toBe(false);
    });

    it("does not require a valid uuid body", () => {
      // Diferente de `isLocalAssetRef`, este utilitário aceita até o prefixo
      // "solto" — é deliberadamente frouxo para os sites que já eram frouxos.
      expect(hasLocalAssetPrefix("localasset://")).toBe(true);
    });
  });

  describe("extractLocalAssetId", () => {
    it("returns the uuid for the bare form", () => {
      expect(extractLocalAssetId(SAMPLE_REF)).toBe(SAMPLE_UUID);
    });

    it("returns the uuid when the crop suffix is present", () => {
      expect(extractLocalAssetId(SAMPLE_CROP_REF)).toBe(SAMPLE_UUID);
    });

    it("returns the uuid when surrounded by whitespace", () => {
      expect(extractLocalAssetId(`  ${SAMPLE_CROP_REF}  `)).toBe(SAMPLE_UUID);
    });

    it("returns null for the legacy folder/file form (no uuid to extract)", () => {
      expect(extractLocalAssetId(SAMPLE_LEGACY)).toBeNull();
    });

    it("returns null for anything that is not a uuid-shaped ref", () => {
      expect(extractLocalAssetId("localasset://")).toBeNull();
      expect(extractLocalAssetId("localasset:")).toBeNull();
      expect(extractLocalAssetId(`${SAMPLE_REF}?x=1`)).toBeNull();
      expect(extractLocalAssetId("localasset://not-a-uuid")).toBeNull();
      expect(extractLocalAssetId("")).toBeNull();
      expect(extractLocalAssetId(null)).toBeNull();
      expect(extractLocalAssetId(undefined)).toBeNull();
    });

    it("is case-insensitive on the uuid", () => {
      expect(
        extractLocalAssetId(`localasset://${SAMPLE_UUID.toUpperCase()}`),
      ).toBe(SAMPLE_UUID.toUpperCase());
    });
  });

  describe("parseCropRef / buildCropRef (round-trip)", () => {
    it("parses the crop ref into { id, crop }", () => {
      expect(parseCropRef(SAMPLE_CROP_REF)).toEqual({
        id: SAMPLE_UUID,
        crop: SAMPLE_CROP,
      });
    });

    it("returns null for the bare form (no crop suffix)", () => {
      expect(parseCropRef(SAMPLE_REF)).toBeNull();
    });

    it("returns null for the legacy folder/file form", () => {
      expect(parseCropRef(SAMPLE_LEGACY)).toBeNull();
    });

    it("returns null for invalid input", () => {
      expect(parseCropRef("localasset://")).toBeNull();
      expect(parseCropRef("localasset://not-a-uuid/crop/0_0_0_0")).toBeNull();
      expect(parseCropRef(`${SAMPLE_REF}/crop/not-a-key`)).toBeNull();
      expect(parseCropRef("")).toBeNull();
      expect(parseCropRef(null)).toBeNull();
    });

    it("accepts negative integers in the crop key (test requirement)", () => {
      const ref = `${SAMPLE_REF}/crop/-1_-2_-3_-4`;
      const parsed = parseCropRef(ref);
      expect(parsed).toEqual({ id: SAMPLE_UUID, crop: "-1_-2_-3_-4" });
      // E reconstrói exatamente a mesma string.
      expect(buildCropRef(parsed.id, parsed.crop)).toBe(ref);
    });

    it("round-trips a canonical positive crop key", () => {
      const parsed = parseCropRef(SAMPLE_CROP_REF);
      expect(parsed).not.toBeNull();
      expect(buildCropRef(parsed.id, parsed.crop)).toBe(SAMPLE_CROP_REF);
    });

    it("buildCropRef strips an empty crop key back to the bare form", () => {
      expect(buildCropRef(SAMPLE_UUID, "")).toBe(SAMPLE_REF);
    });

    it("buildCropRef returns '' when id is empty", () => {
      expect(buildCropRef("", "0_0_0_0")).toBe("");
      expect(buildCropRef("   ", "0_0_0_0")).toBe("");
    });
  });

  describe("forEachLocalAssetRef (multi-ref iteration)", () => {
    it("finds 2 refs in a single text and yields full + uuid for each", () => {
      const text = `Veja ${SAMPLE_REF} e depois ${SAMPLE_CROP_REF} no slide seguinte.`;
      const seen = [];
      forEachLocalAssetRef(text, (ref, uuid) => seen.push({ ref, uuid }));
      expect(seen).toEqual([
        { ref: SAMPLE_REF, uuid: SAMPLE_UUID },
        { ref: SAMPLE_CROP_REF, uuid: SAMPLE_UUID },
      ]);
    });

    it("finds the legacy folder/file form and reports uuid=null", () => {
      const text = `Figura: ${SAMPLE_LEGACY}`;
      const seen = [];
      forEachLocalAssetRef(text, (ref, uuid) => seen.push({ ref, uuid }));
      expect(seen).toEqual([{ ref: SAMPLE_LEGACY, uuid: null }]);
    });

    it("ignores inputs that do not match", () => {
      const seen = [];
      forEachLocalAssetRef(
        "Sem refs aqui, só https://example.com/foo.png e javascript:alert(1)",
        (ref, uuid) => seen.push({ ref, uuid }),
      );
      expect(seen).toEqual([]);
    });

    it("is a no-op when the text is empty/null", () => {
      const seen = [];
      forEachLocalAssetRef("", (ref, uuid) => seen.push({ ref, uuid }));
      forEachLocalAssetRef(null, (ref, uuid) => seen.push({ ref, uuid }));
      expect(seen).toEqual([]);
    });

    it("does nothing when fn is not a function", () => {
      // Não deve lançar — apenas retorna cedo.
      expect(() => forEachLocalAssetRef(SAMPLE_REF, null)).not.toThrow();
      expect(() => forEachLocalAssetRef(SAMPLE_REF, undefined)).not.toThrow();
    });
  });

  describe("constants used by tests and external callers", () => {
    // Garante que os símbolos exportados não mudem de nome/valor — outros
    // módulos vão importar `LOCAL_ASSET_PREFIX` e `LOCAL_ASSET_UUID_ONLY`.
    it("LOCAL_ASSET_PREFIX is anchored at start and case-insensitive", () => {
      expect(LOCAL_ASSET_PREFIX.source).toBe("^localasset:\\/\\/");
      expect(LOCAL_ASSET_PREFIX.flags).toBe("i");
    });

    it("LOCAL_ASSET_UUID_ONLY requires bare uuid with no suffix", () => {
      expect(LOCAL_ASSET_UUID_ONLY.test(SAMPLE_REF)).toBe(true);
      expect(LOCAL_ASSET_UUID_ONLY.test(SAMPLE_CROP_REF)).toBe(false);
      expect(LOCAL_ASSET_UUID_ONLY.test(SAMPLE_LEGACY)).toBe(false);
    });
  });
});
