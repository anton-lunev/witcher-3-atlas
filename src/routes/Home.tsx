import { useTranslation } from "react-i18next";

export function Home() {
  const { t } = useTranslation();
  return <p>{t("home.intro")}</p>;
}
