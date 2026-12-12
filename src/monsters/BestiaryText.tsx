import { useAtom, useAtomValue } from "@effect/atom-react";
import { Button, buttonVariants } from "../components/ui/button.tsx";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { AsyncResult } from "effect/reactivity";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  activeLocaleAtom,
  bestiaryStringsAtom,
  isSettledFailure,
  successOf,
  useOptionalDataAtom,
} from "../data/atlas-data.ts";
import { plainGameText, textOf } from "../data/names.ts";
import type { BestiaryEntry } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { revealedEntriesAtom } from "../state/preferences.ts";
import { ExpanderArrow } from "../ui/ExpanderArrow.tsx";
import { shownParagraphs } from "./model.ts";
import { MonsterPicture } from "./MonsterPicture.tsx";

// The entry's picture and paragraphs behind a disclosure, so the card stays compact and the
// descriptions file loads only when one opens (docs/ui.md section 6.28). `unlocked`: the paragraph
// GUIDs a save has unlocked; without a save only the first paragraph shows until spoilers are on.
export function BestiaryText(props: {
  readonly entry: BestiaryEntry;
  readonly name: string;
  readonly title: string;
  readonly unlocked?: ReadonlySet<string> | undefined;
  readonly initiallyOpen?: boolean | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const [open, setOpen] = useState(props.initiallyOpen ?? false);
  const { entry, name } = props;
  if (entry.descriptions.length === 0 && entry.picture === undefined) return null;
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger
        className={buttonVariants({ variant: "action" })}
        aria-label={t("monster.entryOf", { name })}
      >
        {t("monster.entry")}
        <ExpanderArrow />
      </CollapsibleTrigger>
      <CollapsiblePanel className="grid gap-w3-block pt-w3-heading">
        {open ? (
          <>
            {entry.picture === undefined ? null : (
              <MonsterPicture
                src={`${import.meta.env.BASE_URL}${entry.picture}`}
                name={name}
                title={props.title}
              />
            )}
            <Paragraphs entry={entry} name={name} unlocked={props.unlocked} />
          </>
        ) : null}
      </CollapsiblePanel>
    </Collapsible>
  );
}

export function Paragraphs(props: {
  readonly entry: BestiaryEntry;
  readonly name: string;
  readonly full?: boolean;
  readonly unlocked: ReadonlySet<string> | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const { entry, name } = props;
  const [revealed, setRevealed] = useAtom(revealedEntriesAtom);
  const result = useOptionalDataAtom(
    entry.descriptions.length > 0,
    bestiaryStringsAtom(useAtomValue(activeLocaleAtom)),
  );
  const texts = successOf(result);
  const unavailable =
    isSettledFailure(result) || (AsyncResult.isSuccess(result) && !result.waiting);
  const { shown, hidden } = shownParagraphs(entry, props.unlocked, revealed.has(entry.id));
  return (
    <>
      {entry.descriptions.length > 0 && texts === undefined ? (
        <p role="status">{unavailable ? t("catalog.unavailable") : t("catalog.loading")}</p>
      ) : null}
      {texts === undefined
        ? null
        : shown.map(({ stringId }) => {
            const text = textOf(texts, stringId);
            return text === undefined ? null : (
              <p key={stringId} className="whitespace-pre-line text-w3-body w3-type-body">
                {plainGameText(text)}
              </p>
            );
          })}
      {texts === undefined || hidden === 0 ? null : (
        <div className="grid gap-1">
          {props.full ? null : (
            <p className="text-w3-sub">
              {t("monster.hiddenParagraphs", {
                count: hidden,
                number: formatNumber(hidden, i18n.language),
              })}
            </p>
          )}
          <Button
            variant="action"
            aria-label={t("monster.spoilersOf", { name })}
            onClick={() => setRevealed((current) => new Set([...current, entry.id]))}
          >
            {props.full
              ? t("monster.full.spoilers", {
                  count: hidden,
                  number: formatNumber(hidden, i18n.language),
                })
              : t("monster.spoilers")}
          </Button>
        </div>
      )}
    </>
  );
}
