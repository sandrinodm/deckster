import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream } from 'pdf-lib';
import { describe, expect, it } from 'vite-plus/test';

import { writeMetadata, xmpPacket } from '#pdf/pdf-metadata.ts';

describe('xmpPacket', () => {
  it('escapes the title and leaves the creator out without an author', () => {
    const packet = xmpPacket({
      title: 'Q4 <launch> & more',
      author: null,
      language: 'de-DE',
      date: new Date('2026-01-02T03:04:05.678Z'),
    });
    expect(packet).toContain('Q4 &lt;launch&gt; &amp; more');
    expect(packet).not.toContain('dc:creator');
    expect(packet).toContain('<rdf:li>de-DE</rdf:li>');
    expect(packet).toContain('<xmp:ModifyDate>2026-01-02T03:04:05Z</xmp:ModifyDate>');
    expect(packet.startsWith('<?xpacket begin="﻿"')).toBe(true);
    expect(packet.endsWith('<?xpacket end="w"?>')).toBe(true);
  });

  it('drops characters XML 1.0 forbids so the packet stays well formed', () => {
    const packet = xmpPacket({
      title: 'Q1\u0001\u000b',
      author: 'A\u0000B\ufffe',
      language: 'en-US',
      date: new Date('2026-01-02T03:04:05.678Z'),
    });
    expect(packet).toContain('>Q1</rdf:li>');
    expect(packet).toContain('<rdf:li>AB</rdf:li>');
    // eslint-disable-next-line no-control-regex
    expect(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/.test(packet)).toBe(false);
  });
});

/**
 * Reads the uncompressed XMP packet written to the catalog.
 */
function readXmp(document: PDFDocument): string {
  const stream = document.catalog.lookup(PDFName.of('Metadata'));
  if (!(stream instanceof PDFRawStream)) {
    throw new Error('Expected the PDF to have an XMP metadata stream.');
  }

  return new TextDecoder().decode(stream.getContents());
}

describe('writeMetadata', () => {
  it('strips XML-forbidden characters from both Info and XMP metadata', async () => {
    const document = await PDFDocument.create();
    writeMetadata(document, {
      title: 'Quarter\u0000ly review',
      language: 'en-US',
      date: new Date(0),
      classification: 'Internal\u000bOnly\ufffe',
    });
    const reopened = await PDFDocument.load(await document.save(), { updateMetadata: false });
    const info = reopened.context.lookup(reopened.context.trailerInfo.Info, PDFDict);
    expect(reopened.getTitle()).toBe('Quarterly review');
    expect(info.lookup(PDFName.of('Classification'), PDFHexString).decodeText()).toBe(
      'InternalOnly',
    );
    const xmp = readXmp(reopened);
    expect(xmp).toContain('>Quarterly review</rdf:li>');
    expect(xmp).toContain('<pdfx:Classification>InternalOnly</pdfx:Classification>');
  });

  it('round-trips document properties and Purview metadata in Info and XMP', async () => {
    const document = await PDFDocument.create();
    const label = {
      id: '12345678-1234-1234-1234-123456789abc',
      siteId: '22345678-1234-1234-1234-123456789abc',
      name: 'Board & legal',
      method: 'Privileged',
    } as const;
    const date = new Date('2026-01-02T03:04:05.678Z');
    writeMetadata(document, {
      title: 'Operating review',
      language: 'en-US',
      date,
      author: 'Amélie & team',
      subject: 'Launch <review>',
      keywords: ['Board', 'Q4'],
      classification: 'Confidential & restricted',
      sensitivityLabel: label,
    });
    const reopened = await PDFDocument.load(await document.save(), { updateMetadata: false });
    expect(reopened.getAuthor()).toBe('Amélie & team');
    expect(reopened.getSubject()).toBe('Launch <review>');
    expect(reopened.getKeywords()).toBe('Board Q4');
    const info = reopened.context.lookup(reopened.context.trailerInfo.Info, PDFDict);
    const prefix = `MSIP_Label_${label.id}`;
    const expected = {
      Classification: 'Confidential & restricted',
      [`${prefix}_Enabled`]: 'true',
      [`${prefix}_SetDate`]: date.toISOString(),
      [`${prefix}_Method`]: 'Privileged',
      [`${prefix}_Name`]: label.name,
      [`${prefix}_SiteId`]: label.siteId,
    };
    for (const [name, value] of Object.entries(expected)) {
      expect(info.lookup(PDFName.of(name), PDFHexString).decodeText()).toBe(value);
    }

    const xmp = readXmp(reopened);
    expect(xmp).toContain(
      '<dc:description><rdf:Alt><rdf:li xml:lang="x-default">Launch &lt;review&gt;',
    );
    expect(xmp).toContain('<pdf:Keywords>Board Q4</pdf:Keywords>');
    expect(xmp).toContain(
      '<pdfx:Classification>Confidential &amp; restricted</pdfx:Classification>',
    );
    expect(xmp).toContain(`<pdfx:${prefix}_Name>Board &amp; legal</pdfx:${prefix}_Name>`);
  });

  it('omits custom properties when classification and the label are absent', async () => {
    const document = await PDFDocument.create();
    writeMetadata(document, { title: 'Review', date: new Date(), language: 'en-US' });
    const reopened = await PDFDocument.load(await document.save(), { updateMetadata: false });
    const info = reopened.context.lookup(reopened.context.trailerInfo.Info, PDFDict);
    expect(
      info
        .keys()
        .map((key) => key.decodeText())
        .sort(),
    ).toEqual(['CreationDate', 'Creator', 'ModDate', 'Producer', 'Title']);
    expect(readXmp(reopened)).not.toContain('pdfx:');
  });
});
