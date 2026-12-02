import type { DocumentMetadata } from '@deckster/engine/document-metadata';

import type { OpcPackage } from '#ooxml/opc-package.ts';

import { classificationProperties } from '#document-metadata.ts';
import { el, escapeXml, XML_DECLARATION } from '#ooxml/xml.ts';
import { CONTENT_TYPE, REL } from '#pptx/namespaces.ts';

/**
 * The property set ID reserved by OOXML for custom document properties.
 */
const CUSTOM_PROPERTIES_FMTID = '{D5CDD505-2E9C-101B-9397-08002B2CF9AE}';

/**
 * The ID of the first custom property in an Office document.
 */
const FIRST_CUSTOM_PROPERTY_ID = 2;

/**
 * Adds a custom properties part and package relationship for a classification or label.
 */
export function writeCustomProperties(
  pkg: OpcPackage,
  metadata: DocumentMetadata | undefined,
  date: Date,
): void {
  if (metadata === undefined) {
    return;
  }

  const properties = classificationProperties(metadata, date);
  const label = metadata.sensitivityLabel;
  if (label !== undefined) {
    // ContentBits records the policy markings applied, which is zero for this export.
    properties.push([`MSIP_Label_${label.id}_ContentBits`, '0'], ['Sensitivity', label.id]);
  }

  if (properties.length === 0) {
    return;
  }

  const path = 'docProps/custom.xml';
  const xml =
    XML_DECLARATION +
    el(
      'Properties',
      {
        xmlns: 'http://schemas.openxmlformats.org/officeDocument/2006/custom-properties',
        'xmlns:vt': 'http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes',
      },
      ...properties.map(([name, value], index) =>
        el(
          'property',
          { fmtid: CUSTOM_PROPERTIES_FMTID, pid: FIRST_CUSTOM_PROPERTY_ID + index, name },
          el('vt:lpwstr', {}, escapeXml(value)),
        ),
      ),
    );
  pkg.addPart(path, xml, CONTENT_TYPE.customProperties);
  pkg.relate('', REL.customProperties, path);
}
