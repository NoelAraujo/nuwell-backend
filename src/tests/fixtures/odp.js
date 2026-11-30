// Fixtures ODP para os specs: monta um zip .odp válido em memória com JSZip,
// seguindo a estrutura real exportada pelo LibreOffice Impress.
import JSZip from "jszip";

const CONTENT_NS =
  'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ' +
  'xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" ' +
  'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" ' +
  'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" ' +
  'xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" ' +
  'xmlns:presentation="urn:oasis:names:tc:opendocument:xmlns:presentation:1.0" ' +
  'xmlns:xlink="http://www.w3.org/1999/xlink" ' +
  'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" ' +
  'xmlns:math="http://www.w3.org/1998/Math/MathML" ' +
  'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" ' +
  'office:version="1.2"';

const STYLES_NS =
  'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ' +
  'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" ' +
  'xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" ' +
  'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" ' +
  'xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"';

/** styles.xml padrão: page-layout 25,4×14,288 cm (960×540 px) + master BLANK. */
export function defaultStylesXml({ backgroundColor = "#ffffff" } = {}) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<office:document-styles ${STYLES_NS} office:version="1.2">
  <office:styles>
    <style:page-layout style:name="PM1">
      <style:page-layout-properties fo:page-width="25.4cm" fo:page-height="14.288cm"/>
    </style:page-layout>
    <style:master-page style:name="BLANK" style:page-layout-name="PM1" draw:style-name="Mdp1"/>
    <style:style style:name="Mdp1" style:family="drawing-page">
      <style:drawing-page-properties draw:fill="solid" draw:fill-color="${backgroundColor}"/>
    </style:style>
    <style:style style:name="T1" style:family="text">
      <style:text-properties fo:font-size="32pt" fo:color="#ffffff"/>
    </style:style>
    <style:style style:name="P1" style:family="paragraph">
      <style:paragraph-properties fo:line-height="100%"/>
    </style:style>
  </office:styles>
</office:document-styles>`;
}

/**
 * Monta um .odp em memória.
 *
 * @param {object} param0
 * @param {string[]} param0.pages XML de cada draw:page
 * @param {string} [param0.contentStyles] style:style para automatic-styles
 * @param {string} [param0.stylesXml] Conteúdo do styles.xml
 * @param {Record<string, string | Buffer>} [param0.extraFiles] Arquivos extras
 * @returns {Promise<Buffer>}
 */
export async function buildOdp({
  pages = [],
  contentStyles = "",
  stylesXml = defaultStylesXml(),
  extraFiles = {},
} = {}) {
  const zip = new JSZip();

  zip.file("mimetype", "application/vnd.oasis.opendocument.presentation");
  zip.file(
    "content.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content ${CONTENT_NS}>
  <office:automatic-styles>${contentStyles}</office:automatic-styles>
  <office:body>
    <office:presentation>${pages.join("")}</office:presentation>
  </office:body>
</office:document-content>`,
  );
  zip.file("styles.xml", stylesXml);

  for (const [path, data] of Object.entries(extraFiles || {})) {
    zip.file(path, data);
  }

  return zip.generateAsync({ type: "nodebuffer" });
}

/** Helper: frame de texto com presentation:class (title/outline/subtitle). */
export function textFrameXml({
  class: className = "outline",
  x = "1cm",
  y = "2cm",
  width = "20cm",
  height = "4cm",
  name = "Frame",
  body,
  textStyle = "",
}) {
  return `<draw:frame draw:name="${name}" presentation:style-name="pr1" draw:text-style-name="${textStyle}" draw:layer="layout" svg:width="${width}" svg:height="${height}" svg:x="${x}" svg:y="${y}" presentation:class="${className}" presentation:user-transformed="true"><draw:text-box>${body}</draw:text-box></draw:frame>`;
}

/** Helper: imagem referenciada em Pictures/. */
export function imageFrameXml({
  href,
  x = "1cm",
  y = "1cm",
  width = "10cm",
  height = "8cm",
  name = "Picture",
}) {
  return `<draw:frame draw:name="${name}" draw:style-name="gr1" draw:layer="layout" svg:width="${width}" svg:height="${height}" svg:x="${x}" svg:y="${y}"><draw:image xlink:href="${href}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"><text:p/></draw:image></draw:frame>`;
}
