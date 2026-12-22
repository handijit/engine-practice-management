import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  BackupSettings,
  ExportSettings,
  ImportSettings,
  LICENSE_SECTION,
  LicenseSettingsSection,
  SampleSettings,
  useCompanySettings,
  useMessageTextSettings,
} from "@handijitcom/app-kit/program-react";
import { SettingsPage, useNavigation } from "@handijitcom/app-kit/react";
import {
  ALL_RECORDS,
  isImported,
  MESSAGE_TEXTS,
} from "@handijitcom/engine-practice-management";
import { Alert } from "@handijitcom/ui";
import type { FC } from "react";

import { useEngine } from "../kit";
import type { Route, SettingsSection } from "../routes";
import {
  ConsentSettings,
  FormSettings,
  InstitutionSettings,
  ServiceSettings,
  StaffSettings,
  useConsentSettings,
} from "./settings-lists";
import { RetentionSettings } from "./settings-retention";

type SettingsScreenProps = {
  readonly bridge: ProgramBridge;
  readonly section?: SettingsSection;
};

const HAS_IMPORT = ALL_RECORDS.some(isImported);

/** Ayarlar (TASARIM section 3): app-kit's sections, the engine's own above Yedekleme. */
const SettingsScreen: FC<SettingsScreenProps> = ({
  bridge,
  section = "company",
}) => {
  const navigation = useNavigation<Route>();
  const company = useCompanySettings({
    texts: {
      name: "Kurum adı",
      nameRequired: "Kurum adını yazın.",
      saved: "Kurum bilgileri kaydedildi.",
    },
  });
  const messages = useMessageTextSettings({ texts: MESSAGE_TEXTS });
  const consents = useConsentSettings();
  const { term } = useEngine();
  return (
    <SettingsPage<SettingsSection>
      sections={[
        {
          id: "company",
          label: "Kurum bilgisi",
          description: "Yazdırdığınız her belgenin başında görünür.",
          ...company,
        },
        {
          id: "staff",
          label: "Personel",
          description: `Dosyada sorumlu olan ${term("staff.plural").toLocaleLowerCase("tr-TR")}. Programa girişle ilgisi yoktur.`,
          content: <StaffSettings />,
        },
        {
          id: "services",
          label: "Hizmet ve paketler",
          description: "Fiyatlar KDV dahildir; belgede böyle geçer.",
          content: <ServiceSettings />,
        },
        {
          id: "institutions",
          label: term("institution.plural"),
          description:
            "Ücretin bir bölümünü ödeyen sigorta, firma ve kurumlar.",
          content: <InstitutionSettings />,
        },
        {
          id: "forms",
          label: "Formlar ve ölçümler",
          content: <FormSettings />,
        },
        {
          id: "consents",
          label: "Aydınlatma ve rıza metinleri",
          description:
            "Aydınlatma ile her açık rıza ayrı metindir, ayrı basılır ve ayrı imzalanır.",
          content: (
            <ConsentSettings
              isHealth={consents.form?.isHealth ?? true}
              onHealth={(isHealth) => consents.setForm({ isHealth })}
            />
          ),
          onSave: consents.save,
          isDirty: consents.isDirty,
          isSaving: consents.isSaving,
        },
        {
          id: "retention",
          label: "Saklama ve imha",
          content: <RetentionSettings />,
        },
        ...(MESSAGE_TEXTS.length === 0
          ? []
          : [
              {
                id: "messages" as const,
                label: "Mesaj metinleri",
                ...messages,
              },
            ]),
        {
          id: "import",
          label: HAS_IMPORT ? "İçe ve dışa aktarma" : "Dışa aktarma",
          content: (
            <>
              {HAS_IMPORT && (
                <ImportSettings
                  onStart={() => navigation.navigate({ view: "import" })}
                />
              )}
              <ExportSettings />
            </>
          ),
        },
        { id: "sample", label: "Örnek veri", content: <SampleSettings /> },
        {
          id: "backup",
          label: "Yedekleme",
          content: (
            <div className="hd-practice-stack">
              <Alert
                tone="info"
                title="Programda giriş yoktur"
                variant="inline"
              >
                Bu bilgisayarı açan herkes dosyaları görür. Bilgisayarınıza
                parola koyun ve masadan kalkarken ekranı kilitleyin. Dosyalar
                diskte ve yedekte şifrelidir.
              </Alert>
              <BackupSettings bridge={bridge} />
            </div>
          ),
        },
        {
          id: LICENSE_SECTION,
          label: "Lisans",
          content: <LicenseSettingsSection />,
        },
      ]}
      current={section}
      onSelect={(next) =>
        navigation.replace({ view: "settings", section: next })
      }
    />
  );
};

export { SettingsScreen };
