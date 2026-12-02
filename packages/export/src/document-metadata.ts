import type { DocumentMetadata } from '@deckster/engine/document-metadata';

/**
 * The properties shared by the PDF and PowerPoint document metadata.
 */
export function classificationProperties(
  metadata: Pick<DocumentMetadata, 'classification' | 'sensitivityLabel'>,
  date: Date,
): [string, string][] {
  const properties: [string, string][] = [];
  if (metadata.classification !== undefined) {
    properties.push(['Classification', metadata.classification]);
  }

  const label = metadata.sensitivityLabel;
  if (label !== undefined) {
    const prefix = `MSIP_Label_${label.id}`;
    properties.push(
      [`${prefix}_Enabled`, 'true'],
      [`${prefix}_SetDate`, date.toISOString()],
      [`${prefix}_Method`, label.method],
      [`${prefix}_Name`, label.name],
      [`${prefix}_SiteId`, label.siteId],
    );
  }

  return properties;
}
