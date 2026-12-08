import { RuleTester } from "oxlint/plugins-dev";
import { describe, expect, it, test } from "vitest";
import plugin, { noLiteralUserText } from "../../tools/lint/atlas-plugin.ts";

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "tsx" } } });

const message = (name: string): string =>
  `\`${name}\` is shown or announced to the user: take its text from the catalog.`;

const reports = (code: string, name: string) => ({ code, errors: [{ message: message(name) }] });

test("the plugin is named atlas and registers the rule", () => {
  expect(plugin.meta.name).toBe("atlas");
  expect(plugin.rules["no-literal-user-text"]).toBe(noLiteralUserText);
});

tester.run("no-literal-user-text", noLiteralUserText, {
  valid: [
    // Text from the catalog, or from a variable.
    `<button aria-label={t("close")} />`,
    `<Thing label={name} />`,
    `<input title={open ? t("close") : t("open")} />`,
    // Attributes without a value.
    `<img alt />`,
    `<input placeholder />`,
    // Attributes that are not shown or announced.
    `<div className="x" />`,
    `<div role="application" />`,
    `<Link to="/about" />`,
    `<input type="radio" />`,
    `<input name="layer" />`,
    `<div id="map" />`,
    `<a href="/about" />`,
    // The empty string marks a decorative image.
    `<img alt="" />`,
  ],
  invalid: [
    // A bare string literal.
    reports(`<img alt="Map of Velen" />`, "alt"),
    // A string literal or a template literal in braces.
    reports(`<img alt={"x"} />`, "alt"),
    reports("<img alt={`x`} />", "alt"),
    // Either branch of ?:.
    reports(`<button title={open ? "Close" : t("open")} />`, "title"),
    reports(`<button title={open ? t("close") : "Open"} />`, "title"),
    // Either side of ||, && and ??.
    reports(`<button title={hint || "Hint"} />`, "title"),
    reports(`<button title={"Hint" || hint} />`, "title"),
    reports(`<button title={open && "Close"} />`, "title"),
    reports(`<button title={"Close" && open} />`, "title"),
    reports(`<button title={hint ?? "Hint"} />`, "title"),
    reports(`<button title={"Hint" ?? hint} />`, "title"),
    // Either operand of +.
    reports(`<span title={"Count: " + count} />`, "title"),
    reports(`<span title={count + " items"} />`, "title"),
    reports("<span title={count + `items`} />", "title"),
    // Recursively.
    reports(`<span title={a ? (b ? "x" : t("y")) : t("z")} />`, "title"),
    reports(`<span title={a ? t("x") : hint ?? "Hint"} />`, "title"),
    // A custom component's prop.
    reports(`<Thing label="Visible text" />`, "label"),
    // One per attribute name on the list.
    reports(`<div aria-label="x" />`, "aria-label"),
    reports(`<div aria-description="x" />`, "aria-description"),
    reports(`<div aria-placeholder="x" />`, "aria-placeholder"),
    reports(`<div aria-roledescription="x" />`, "aria-roledescription"),
    reports(`<div aria-valuetext="x" />`, "aria-valuetext"),
    reports(`<img alt="x" />`, "alt"),
    reports(`<div title="x" />`, "title"),
    reports(`<input placeholder="x" />`, "placeholder"),
    reports(`<option label="x" />`, "label"),
  ],
});
