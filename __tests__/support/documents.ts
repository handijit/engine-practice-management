import type { Practice } from "./practice";

/** A document of a file, as main's half of domain-attachment records it. */
const attach = (
  clinic: Practice,
  clientId: string,
  title: string,
  more: Readonly<Record<string, unknown>> = {},
  letter = "a"
): string => {
  const { attachments } = clinic.engine().services;
  const hash = letter.repeat(64);
  attachments.putFile({
    hash,
    storedName: `${hash}.jpg`,
    size: 10,
    mime: "image/jpeg",
    extension: "jpg",
    kind: "image",
    width: null,
    height: null,
    thumbnail: null,
  } as never);
  return attachments.createDocument({
    entity: { type: "practice.client", id: clientId },
    title,
    file: { hash, fileName: `${title}.jpg` },
    ...more,
  } as never).id;
};

/** A document written down before its file is there. */
const note = (
  clinic: Practice,
  clientId: string,
  category: string,
  more: Readonly<Record<string, unknown>> = {}
): string =>
  clinic.engine().services.attachments.createDocument({
    entity: { type: "practice.client", id: clientId },
    title: category,
    category,
    ...more,
  } as never).id;

export { attach, note };
