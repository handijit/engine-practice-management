import { useLoad } from "@handijitcom/app-kit/program-react";
import { SignatureField, WriteButton } from "@handijitcom/app-kit/react";
import type {
  PhotoField,
  Signature,
  SignatureField as SignatureQuestion,
} from "@handijitcom/domain-dynamic-form";
import type {
  AnswerPorts,
  FillPorts,
  FillSlot,
} from "@handijitcom/domain-dynamic-form/react";
import { Field, Input, toast, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { omit } from "@handijitcom/engine-practice-management";

import { entityOf, useDocuments } from "./documents";
import { act } from "./kit";

/** The document type of what a form brings in. */
const CATEGORY = "Form";

/** A kept picture, small; its words when it cannot be shown. */
const Picture = ({
  id,
  alt,
}: {
  readonly id: string;
  readonly alt: string;
}): ReactElement => {
  const { api } = useDocuments();
  const load = useLoad(() => api.preview({ documentId: id }), [id]);
  const source = load.data?.thumbnail ?? load.data?.image ?? null;
  return source === null ? (
    <span>{load.isLoading ? "…" : alt}</span>
  ) : (
    <img className="hd-practice-picture" src={source} alt={alt} />
  );
};

const Pictures = ({
  ids,
  label,
}: {
  readonly ids: readonly string[];
  readonly label: string;
}): ReactElement => (
  <span className="hd-practice-actions">
    {ids.map((id, index) => (
      <Picture key={id} id={id} alt={`${label} ${String(index + 1)}`} />
    ))}
  </span>
);

const PhotoControl = ({
  client,
  slot: { field, value, onChange, error, hint, isDisabled },
}: {
  readonly client: string;
  readonly slot: FillSlot<PhotoField, readonly string[]>;
}): ReactElement => {
  const { api } = useDocuments();
  const ids = value ?? [];
  const add = (): Promise<void> =>
    act(async () => {
      const outcomes = await api.pick({
        entity: entityOf(client),
        purpose: "photo",
        category: CATEGORY,
      });
      const added = outcomes.flatMap((outcome) => {
        if (outcome.status !== "rejected") return [outcome.document.id];
        toast.error(outcome.message);
        return [];
      });
      if (added.length > 0)
        onChange([...new Set([...ids, ...added])].slice(0, field.maxCount));
    });
  return (
    <Field
      label={field.label}
      isRequired={field.required}
      error={error}
      hint={
        hint ??
        `En çok ${String(field.maxCount)} fotoğraf; dosyanın belgelerine eklenir.`
      }
    >
      {(props) => (
        <span className="hd-practice-actions">
          <Pictures ids={ids} label={field.label} />
          <WriteButton
            {...omit(props, "required")}
            type="button"
            variant={UIVariant.SECONDARY}
            disabled={isDisabled || ids.length >= field.maxCount}
            onClick={() => add()}
          >
            Fotoğraf ekle
          </WriteButton>
          {ids.length > 0 && (
            <WriteButton
              type="button"
              variant={UIVariant.SECONDARY}
              disabled={isDisabled}
              onClick={() => onChange(null)}
            >
              Fotoğrafları çıkar
            </WriteButton>
          )}
        </span>
      )}
    </Field>
  );
};

const bytesOf = (dataUrl: string): Uint8Array =>
  Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(",") + 1)), (letter) =>
    letter.charCodeAt(0)
  );

const SignatureControl = ({
  client,
  person,
  slot: { field, value, onChange, error, hint, isDisabled },
}: {
  readonly client: string;
  readonly person: string;
  readonly slot: FillSlot<SignatureQuestion, Signature>;
}): ReactElement => {
  const { api } = useDocuments();
  const [image, setImage] = useState<string | null>(null);
  const [signer, setSigner] = useState(value?.signer ?? person);
  const keep = (): Promise<void> =>
    act(async () => {
      if (image === null) return;
      const [outcome] = await api.attachBytes({
        entity: entityOf(client),
        category: CATEGORY,
        files: [{ name: `${field.label}.png`, bytes: bytesOf(image) }],
      });
      if (outcome === undefined) return;
      if (outcome.status === "rejected") {
        toast.error(outcome.message);
        return;
      }
      onChange({
        ref: outcome.document.id,
        signer: signer.trim(),
        signedAt: new Date().toISOString(),
      });
    });
  if (value !== null)
    return (
      <Field
        label={field.label}
        isRequired={field.required}
        error={error}
        hint={`İmzalayan: ${value.signer}`}
      >
        {(props) => (
          <span className="hd-practice-actions">
            <Picture id={value.ref} alt={field.label} />
            <WriteButton
              {...omit(props, "required")}
              type="button"
              variant={UIVariant.SECONDARY}
              disabled={isDisabled}
              onClick={() => onChange(null)}
            >
              Yeniden imzala
            </WriteButton>
          </span>
        )}
      </Field>
    );
  return (
    <>
      <SignatureField
        label={field.label}
        onChange={setImage}
        isRequired={field.required}
        isDisabled={isDisabled}
        error={error}
        {...(hint === undefined ? {} : { hint })}
      />
      <Field label="İmzalayan" isRequired>
        {(props) => (
          <Input
            {...props}
            value={signer}
            disabled={isDisabled}
            onChange={(event) => setSigner(event.target.value)}
          />
        )}
      </Field>
      <WriteButton
        type="button"
        variant={UIVariant.SECONDARY}
        disabled={isDisabled || image === null || signer.trim() === ""}
        onClick={() => keep()}
      >
        İmzayı forma ekle
      </WriteButton>
    </>
  );
};

/** The controls of a photo and a signature: what they keep is a document of the file. */
const fillPorts = (client: string, person: string): FillPorts => ({
  photo: (slot) => <PhotoControl client={client} slot={slot} />,
  signature: (slot) => (
    <SignatureControl client={client} person={person} slot={slot} />
  ),
});

const ANSWER_PORTS: AnswerPorts = {
  photo: (refs, field) => <Pictures ids={refs} label={field.label} />,
  signature: (signature, field) => (
    <span>
      <Picture id={signature.ref} alt={field.label} /> {signature.signer}
    </span>
  ),
};

export { ANSWER_PORTS, fillPorts };
