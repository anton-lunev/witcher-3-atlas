// Text a user reads or hears must come from the translation catalog.
// react/jsx-no-literals covers JSX children; this rule covers the attributes
// whose value is shown or announced, whether the literal is bare or in braces.
import type { RuleTester } from "oxlint/plugins-dev";

// oxlint 1.97.0 exports no rule or AST node types, so they are derived from
// the rule parameter of RuleTester.run.
type Rule = Parameters<RuleTester["run"]>[1];
type Visitor = ReturnType<NonNullable<Rule["create"]>>;
type JSXAttribute = Parameters<NonNullable<Visitor["JSXAttribute"]>>[0];
type AttributeValue = NonNullable<JSXAttribute["value"]>;
type ContainedExpression = Extract<
  AttributeValue,
  { type: "JSXExpressionContainer" }
>["expression"];

const USER_TEXT_ATTRIBUTES: ReadonlySet<string> = new Set([
  "aria-label",
  "aria-description",
  "aria-placeholder",
  "aria-roledescription",
  "aria-valuetext",
  "alt",
  "title",
  "placeholder",
  "label",
]);

/**
 * True when the value is, or can evaluate to, a string written in the source.
 * The empty string is not text: `alt=""` is how an image is marked decorative.
 */
function hasLiteralText(node: AttributeValue | ContainedExpression): boolean {
  switch (node.type) {
    case "Literal":
      return typeof node.value === "string" && node.value !== "";
    case "TemplateLiteral":
      return true;
    case "ConditionalExpression":
      return hasLiteralText(node.consequent) || hasLiteralText(node.alternate);
    case "LogicalExpression":
      return hasLiteralText(node.left) || hasLiteralText(node.right);
    case "BinaryExpression":
      return node.operator === "+" && (hasLiteralText(node.left) || hasLiteralText(node.right));
    default:
      return false;
  }
}

export const noLiteralUserText = {
  meta: {
    type: "problem",
    docs: { description: "Disallow literal text in attributes that are shown or announced" },
    messages: {
      literal: "`{{name}}` is shown or announced to the user: take its text from the catalog.",
    },
    schema: [],
  },
  create(context) {
    return {
      JSXAttribute(node) {
        if (node.name.type !== "JSXIdentifier" || node.value === null) return;
        const name = node.name.name;
        if (!USER_TEXT_ATTRIBUTES.has(name)) return;
        const value =
          node.value.type === "JSXExpressionContainer" ? node.value.expression : node.value;
        if (hasLiteralText(value)) context.report({ node, messageId: "literal", data: { name } });
      },
    };
  },
} satisfies Rule;

export default {
  meta: { name: "atlas" },
  rules: { "no-literal-user-text": noLiteralUserText },
};
