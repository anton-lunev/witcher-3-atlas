import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";
import { noLiteralUserText } from "../../tools/lint/atlas-plugin.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "tsx" } } });

const reports = (code: string, name: string) => ({
  code,
  errors: [{ messageId: "literal", data: { name } }],
});

const reportsChild = (code: string) => ({ code, errors: [{ messageId: "child" }] });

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
    // The empty string marks a decorative image, in quotes or as a template.
    `<img alt="" />`,
    "<img alt={``} />",
    // A template literal whose only text is whitespace around catalog text.
    '<span title={`${t("a")}`} />',
    '<span title={` ${t("a")} ${t("b")} `} />',
    // value is shown only on a button-like input.
    `<input value="layer" />`,
    `<input type="text" value="layer" />`,
    `<input type="checkbox" value="on" />`,
    `<input type="submit" value={t("send")} />`,
    `<button value="save" />`,
    `<Input type="submit" value="x" />`,
    // Children from the catalog, or from a variable.
    `<p>{t("x")}</p>`,
    `<p>{open ? t("yes") : t("no")}</p>`,
    `<p>{count}</p>`,
    `<p>{count + 1}</p>`,
    `<>{open && t("shown")}</>`,
    `<p>{open && <b>{t("x")}</b>}</p>`,
    `<p>{}</p>`,
    `<p>{/* note */}</p>`,
    // A bare literal child is react/jsx-no-literals' report, not this rule's.
    `<p>{"Bare"}</p>`,
    "<p>{`Bare`}</p>",
    `<>{"Bare"}</>`,
    `<p>{/* note */ "Bare"}</p>`,
    // An expression in an attribute that is not on the list.
    `<input name={open ? "a" : "b"} />`,
  ],
  invalid: [
    // A bare string literal.
    reports(`<img alt="Map of Velen" />`, "alt"),
    // A string literal or a template literal in braces.
    reports(`<img alt={"x"} />`, "alt"),
    reports("<img alt={`x`} />", "alt"),
    // A template literal with text around an expression, or literal text inside one.
    reports('<span title={`Count: ${t("a")}`} />', "title"),
    reports('<span title={`${open ? "Close" : t("open")}`} />', "title"),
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
    // Through a type assertion, a satisfies check or a non-null assertion.
    reports(`<img alt={"x" as string} />`, "alt"),
    reports(`<img alt={"x" satisfies string} />`, "alt"),
    reports(`<img alt={"x"!} />`, "alt"),
    reports(`<img alt={open ? ("x" as string) : t("y")} />`, "alt"),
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
    // value on an input whose type makes it a button.
    reports(`<input type="submit" value="Submit" />`, "value"),
    reports(`<input type="button" value="Go" />`, "value"),
    reports(`<input type="reset" value={"Clear"} />`, "value"),
    reports(`<input type={"submit"} value="Submit" />`, "value"),
    reports(`<input value="Submit" type="submit" />`, "value"),
    // Literal text inside an expression in children.
    reportsChild(`<p>{open ? "Yes" : t("no")}</p>`),
    reportsChild(`<p>{count + " items"}</p>`),
    reportsChild(`<p>{open && "Shown"}</p>`),
    reportsChild(`<>{open && "Shown"}</>`),
    reportsChild(`<p>{hint ?? "None"}</p>`),
    reportsChild('<p>{open ? `${count} items` : t("none")}</p>'),
    reportsChild(`<p>{"x" as string}</p>`),
    reportsChild(`<p>{"x" satisfies string}</p>`),
    reportsChild(`<p>{"x"!}</p>`),
    // Parentheses hide a literal from react/jsx-no-literals, so this rule reports it.
    reportsChild(`<p>{("Paren")}</p>`),
    reportsChild("<p>{(`Paren`)}</p>"),
    // A child of an element passed as a prop.
    reportsChild(`<Thing icon={<b>{open && "x"}</b>} />`),
  ],
});
