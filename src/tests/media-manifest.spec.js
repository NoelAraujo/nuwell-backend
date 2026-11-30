import { beforeEach, describe, expect, it } from "vitest";
import JSZip from "jszip";

import { pptxAdapter } from "../parsers/formats/pptx/pptx-adapter.js";
import { odpAdapter } from "../parsers/formats/odp/odp-adapter.js";
import AssetRegistryService from "../services/AssetRegistryService.js";
import {
  MEDIA_MANIFEST_PATH,
  readMediaManifest,
  withManifestFallback,
} from "../parsers/formats/shared/media-manifest.js";
import { buildOdp, imageFrameXml } from "./fixtures/odp.js";

const LOCAL_UUID = "11111111-1111-4111-8111-111111111111";
const LOCAL_REF = `localasset://${LOCAL_UUID}`;

/** Manifesto como o frontend o escreve dentro do pacote. */
function manifestJson(entries) {
  return JSON.stringify({
    version: 1,
    generator: "nuwell-frontend",
    media: entries.map((entry) => ({
      path: entry.path,
      ref: entry.ref,
      mimeType: entry.mimeType,
      sizeBytes: entry.sizeBytes,
      width: entry.width ?? null,
      height: entry.height ?? null,
    })),
  });
}

/** PPTX com uma imagem referenciada cujos bytes NÃO estão no pacote. */
async function buildSlimPptx({ manifest } = {}) {
  const zip = new JSZip();

  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
</Types>`,
  );

  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`,
  );

  zip.file(
    "ppt/presentation.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:sldSz cx="9144000" cy="6858000"/>
  <p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst>
</p:presentation>`,
  );

  zip.file(
    "ppt/_rels/presentation.xml.rels",
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
</Relationships>`,
  );

  zip.file(
    "ppt/slides/_rels/slide1.xml.rels",
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/diagram.png"/>
</Relationships>`,
  );

  zip.file(
    "ppt/slides/slide1.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
  xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:cSld>
    <p:spTree>
      <p:pic>
        <p:nvPicPr><p:nvPr/></p:nvPicPr>
        <p:blipFill><a:blip r:embed="rId2"/></p:blipFill>
        <p:spPr>
          <a:xfrm><a:off x="914400" y="685800"/><a:ext cx="3657600" cy="2743200"/></a:xfrm>
        </p:spPr>
      </p:pic>
    </p:spTree>
  </p:cSld>
</p:sld>`,
  );

  if (manifest) {
    zip.file(MEDIA_MANIFEST_PATH, manifest);
  }

  return zip.generateAsync({ type: "nodebuffer" });
}

const PPTX_FILE = {
  originalName: "imagens.pptx",
  extension: "pptx",
  fileId: "77777777-7777-4777-8777-777777777777",
  mimeType:
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

describe("media manifest (mídia fica no navegador)", () => {
  beforeEach(() => {
    AssetRegistryService.clear();
  });

  it("lê o manifesto e indexa por caminho completo e nome base", async () => {
    const zip = new JSZip();
    zip.file(
      MEDIA_MANIFEST_PATH,
      manifestJson([
        {
          path: "ppt/media/image1.png",
          ref: LOCAL_REF,
          mimeType: "image/png",
          sizeBytes: 2048,
          width: 640,
          height: 480,
        },
      ]),
    );

    const manifest = await readMediaManifest(zip);
    expect(manifest.get("ppt/media/image1.png")).toMatchObject({
      ref: LOCAL_REF,
      uuid: LOCAL_UUID,
      mimeType: "image/png",
      sizeBytes: 2048,
      width: 640,
      height: 480,
    });
    expect(manifest.get("image1.png")?.ref).toBe(LOCAL_REF);
  });

  it("ignora manifesto ausente, corrompido ou com ref inválida", async () => {
    const empty = await readMediaManifest(new JSZip());
    expect(empty.size).toBe(0);

    const broken = new JSZip();
    broken.file(MEDIA_MANIFEST_PATH, "{ not json");
    expect((await readMediaManifest(broken)).size).toBe(0);

    const invalidRef = new JSZip();
    invalidRef.file(
      MEDIA_MANIFEST_PATH,
      manifestJson([
        { path: "ppt/media/a.png", ref: "https://example.com/a.png" },
      ]),
    );
    expect((await readMediaManifest(invalidRef)).size).toBe(0);
  });

  it("não anexa referência local quando o pacote ainda traz os bytes", () => {
    const asset = {
      path: "ppt/media/image1.png",
      contentType: "image/png",
      base64: "AAAA",
    };
    const manifest = new Map([
      ["ppt/media/image1.png", { ref: LOCAL_REF, uuid: LOCAL_UUID }],
    ]);
    expect(withManifestFallback(asset, manifest)).toBe(asset);
  });

  it("pptx sem mídia: parser expõe a referência local e o adapter não registra bytes", async () => {
    const buffer = await buildSlimPptx({
      manifest: manifestJson([
        {
          path: "ppt/media/diagram.png",
          ref: LOCAL_REF,
          mimeType: "image/png",
          sizeBytes: 12,
          width: 800,
          height: 600,
        },
      ]),
    });

    const ingestion = await pptxAdapter.ingest({ buffer });
    const parsed = await pptxAdapter.parse({ ingestion });

    const parsedAsset = parsed.assets.find(
      (asset) => asset.path === "ppt/media/diagram.png",
    );
    expect(parsedAsset).toMatchObject({
      localRef: LOCAL_REF,
      localOnly: true,
      width: 800,
      height: 600,
    });
    expect(parsedAsset.base64).toBeUndefined();

    const collected = await pptxAdapter.collectAssets({
      parsed,
      file: PPTX_FILE,
    });
    const localAsset = collected.find(
      (asset) => asset.name === "ppt/media/diagram.png" && asset.resolvedUrl,
    );
    expect(localAsset).toEqual(
      expect.objectContaining({
        assetId: LOCAL_UUID,
        name: "ppt/media/diagram.png",
        origin: "embedded",
        status: "resolved",
        resolvedUrl: LOCAL_REF,
        localOnly: true,
        mimeType: "image/png",
        width: 800,
        height: 600,
      }),
    );
    expect(
      collected.some((asset) =>
        String(asset.resolvedUrl || "").includes("/api/assets/"),
      ),
    ).toBe(false);

    // Nada foi para o registro do servidor.
    expect(AssetRegistryService.listAssets()).toHaveLength(0);
  });

  it("odp sem mídia: recorte vira localasset://<uuid>/crop/... para o frontend cortar", async () => {
    // Clip de 1cm embaixo numa imagem de 400x200 (manifesto): 1cm ≈ 38px →
    // bottomRatio ≈ 0,19 → chave 0_0_0_190 e altura final ≈ 162px.
    const buffer = await buildOdp({
      pages: [
        `<draw:page draw:name="page1" draw:master-page-name="BLANK">`,
        imageFrameXml({ href: "Pictures/foto.png" }),
        `</draw:page>`,
      ],
      contentStyles: `<style:style style:name="gr1" style:family="graphic"><style:graphic-properties fo:clip="rect(0cm, 0cm, 1cm, 0cm)"/></style:style>`,
      extraFiles: {
        [MEDIA_MANIFEST_PATH]: manifestJson([
          {
            path: "Pictures/foto.png",
            ref: LOCAL_REF,
            mimeType: "image/png",
            sizeBytes: 99,
            width: 400,
            height: 200,
          },
        ]),
      },
    });

    const file = {
      originalName: "aula.odp",
      extension: "odp",
      mimeType: "application/vnd.oasis.opendocument.presentation",
      fileId: "99999999-9999-4999-8999-999999999999",
    };

    const ingestion = await odpAdapter.ingest({ buffer });
    const parsed = await odpAdapter.parse({ ingestion });

    const croppedAsset = parsed.assets.find((asset) =>
      String(asset.path).includes("_crop_"),
    );
    expect(croppedAsset).toBeTruthy();
    expect(croppedAsset.path).toBe("Pictures/foto_crop_0_0_0_190.png");
    expect(croppedAsset.localRef).toBe(`${LOCAL_REF}/crop/0_0_0_190`);
    expect(croppedAsset.width).toBe(400);
    expect(croppedAsset.height).toBe(162);
    // Sem bytes: nada de base64.
    expect(croppedAsset.base64).toBeUndefined();

    const collected = await odpAdapter.collectAssets({ parsed, file });
    const localAsset = collected.find((asset) =>
      asset.resolvedUrl?.includes("/crop/"),
    );
    expect(localAsset).toEqual(
      expect.objectContaining({
        assetId: LOCAL_UUID,
        origin: "embedded",
        status: "resolved",
        resolvedUrl: `${LOCAL_REF}/crop/0_0_0_190`,
        localOnly: true,
      }),
    );
    // O asset recortado não pode ter virado asset do servidor.
    expect(AssetRegistryService.listAssets()).toHaveLength(0);
  });

  it("odp: draw:transform rotate em radianos vira graus na block da imagem", async () => {
    // -0,113271868454432 rad ≈ -6,49° (é o formato que o LibreOffice escreve).
    const buffer = await buildOdp({
      pages: [
        `<draw:page draw:name="page1" draw:master-page-name="BLANK">`,
        `<draw:frame draw:name="Foto" draw:layer="layout" svg:width="10cm" svg:height="8cm" draw:transform="rotate (-0.113271868454432) translate (16.01cm 0.739cm)">` +
          `<draw:image xlink:href="Pictures/foto.png" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"><text:p/></draw:image>` +
          `</draw:frame>`,
        `</draw:page>`,
      ],
      extraFiles: {
        [MEDIA_MANIFEST_PATH]: manifestJson([
          {
            path: "Pictures/foto.png",
            ref: LOCAL_REF,
            mimeType: "image/png",
            sizeBytes: 99,
            width: 400,
            height: 320,
          },
        ]),
      },
    });

    const ingestion = await odpAdapter.ingest({ buffer });
    const parsed = await odpAdapter.parse({ ingestion });

    const imageBlock = (parsed.slides[0].frames || [])
      .flatMap((frame) => frame.blocks || [])
      .find((block) => block.kind === "image");

    expect(imageBlock).toBeTruthy();
    expect(imageBlock.rotation).toBeCloseTo(-6.49, 1);
  });

  it("odp sem mídia: parser expõe a referência local e o adapter não registra bytes", async () => {
    const buffer = await buildOdp({
      pages: [
        `<draw:page draw:name="page1" draw:master-page-name="BLANK">`,
        imageFrameXml({ href: "Pictures/foto.png" }),
        `</draw:page>`,
      ],
      extraFiles: {
        [MEDIA_MANIFEST_PATH]: manifestJson([
          {
            path: "Pictures/foto.png",
            ref: LOCAL_REF,
            mimeType: "image/png",
            sizeBytes: 99,
            width: 320,
            height: 240,
          },
        ]),
      },
    });

    const file = {
      originalName: "aula.odp",
      extension: "odp",
      mimeType: "application/vnd.oasis.opendocument.presentation",
      fileId: "88888888-8888-4888-8888-888888888888",
    };

    const ingestion = await odpAdapter.ingest({ buffer });
    const parsed = await odpAdapter.parse({ ingestion });

    const parsedAsset = parsed.assets.find(
      (asset) => asset.path === "Pictures/foto.png",
    );
    expect(parsedAsset).toMatchObject({ localRef: LOCAL_REF, localOnly: true });
    expect(parsedAsset.base64).toBeUndefined();

    const collected = await odpAdapter.collectAssets({ parsed, file });
    const localAsset = collected.find(
      (asset) => asset.name === "Pictures/foto.png" && asset.resolvedUrl,
    );
    expect(localAsset).toEqual(
      expect.objectContaining({
        assetId: LOCAL_UUID,
        name: "Pictures/foto.png",
        resolvedUrl: LOCAL_REF,
        localOnly: true,
        status: "resolved",
      }),
    );
    expect(
      collected.some((asset) =>
        String(asset.resolvedUrl || "").includes("/api/assets/"),
      ),
    ).toBe(false);
    expect(AssetRegistryService.listAssets()).toHaveLength(0);
  });
});
