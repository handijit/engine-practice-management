import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  BackupSettings,
  ExportSettings,
  ImportSettings,
  LicenseSettingsSection,
  SampleSettings,
  useCompanySettings,
  useDocumentChoiceSettings,
  useMessageTextSettings,
} from "@handijitcom/app-kit/program-react";
import { SettingsPage, useNavigation } from "@handijitcom/app-kit/react";
import type { SettingsSectionId } from "@handijitcom/app-kit/react";
import {
  ALL_RECORDS,
  isImported,
  messageTextsOf,
} from "@handijitcom/engine-practice-management";
import { Alert } from "@handijitcom/ui";
import type { FC } from "react";

import { useEngine } from "../kit";
import type { Route } from "../routes";

type SettingsScreenProps = {
  readonly bridge: ProgramBridge;
  readonly section?: SettingsSectionId;
};

const HAS_IMPORT = ALL_RECORDS.some(isImported);

/** Ayarlar (TASARIM section 2): app-kit's closed list of sections. */
const SettingsScreen: FC<SettingsScreenProps> = ({
  bridge,
  section = "company",
}) => {
  const { profile } = useEngine();
  const navigation = useNavigation<Route>();
  const company = useCompanySettings({
    texts: {
      name: "Kurum adı",
      nameRequired: "Kurum adını yazın.",
      saved: "Kurum bilgileri kaydedildi.",
    },
  });
  const messages = useMessageTextSettings({
    texts: messageTextsOf(profile.text),
  });
  const documents = useDocumentChoiceSettings();
  return (
    <SettingsPage
      sections={[
        {
          id: "company",
          label: "Kurum bilgisi",
          description: "Yazdırdığınız her belgenin başında görünür.",
          ...company,
        },
        { id: "documents", ...documents },
        { id: "messages", ...messages },
        {
          id: "transfer",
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
        { id: "sample", content: <SampleSettings /> },
        {
          id: "backup",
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
          id: "license",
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
