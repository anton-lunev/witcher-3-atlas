// Text a user reads or hears must come from the translation catalog.
// react/jsx-no-literals reports a literal written directly as a JSX child,
// bare or in braces. This rule covers the rest: literal text inside an
// expression in children, and the attributes whose value is shown or announced.
import type { RuleTester } from "oxlint/plugins-dev";

// oxlint 1.97.0 exports no rule or AST node types, so they are derived from
// the rule parameter of RuleTester.run.
type Rule = Parameters<RuleTester["run"]>[1];
type Visitor = ReturnType<NonNullable<Rule["create"]>>;
type JSXAttribute = Parameters<NonNullable<Visitor["JSXAttribute"]>>[0];
type JSXExpressionContainer = Parameters<NonNullable<Visitor["JSXExpressionContainer"]>>[0];
type AttributeValue = NonNullable<JSXAttribute["value"]>;
type ContainedExpression = JSXExpressionContainer["expression"];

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

// An <input> of these types shows its value as the button's text.
const BUTTON_INPUT_TYPES: ReadonlySet<string> = new Set(["submit", "button", "reset"]);

/**
 * True when the value is, or can evaluate to, a string written in the source.
 * The empty string is not text: `alt=""` is how an image is marked decorative.
 * A template literal is text when one of its parts outside `${…}` holds more
 * than whitespace, or when an expression inside it has literal text.
 */
function hasLiteralText(node: AttributeValue | ContainedExpression): boolean {
  switch (node.type) {
    case "Literal":
      return typeof node.value === "string" && node.value !== "";
    case "TemplateLiteral":
      return (
        node.quasis.some((quasi) => (quasi.value.cooked ?? quasi.value.raw).trim() !== "") ||
        node.expressions.some(hasLiteralText)
      );
    case "TSAsExpression":
    case "TSSatisfiesExpression":
    case "TSNonNullExpression":
      return hasLiteralText(node.expression);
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

/** An attribute's value without its braces. */
function unbraced(value: AttributeValue): AttributeValue | ContainedExpression {
  return value.type === "JSXExpressionContainer" ? value.expression : value;
}

/** The string an attribute is set to, when it is written as a literal. */
function literalValue(attribute: JSXAttribute): string | undefined {
  const value = attribute.value === null ? null : unbraced(attribute.value);
  return value?.type === "Literal" && typeof value.value === "string" ? value.value : undefined;
}

/** True for `value` on an `<input>` whose literal `type` makes it a button. */
function isButtonInputValue(attribute: JSXAttribute, name: string): boolean {
  const element = attribute.parent;
  if (name !== "value" || element.type !== "JSXOpeningElement") return false;
  if (element.name.type !== "JSXIdentifier" || element.name.name !== "input") return false;
  return element.attributes.some((sibling) => {
    if (sibling.type !== "JSXAttribute" || sibling.name.type !== "JSXIdentifier") return false;
    if (sibling.name.name !== "type") return false;
    const type = literalValue(sibling);
    return type !== undefined && BUTTON_INPUT_TYPES.has(type.toLowerCase());
  });
}

export const noLiteralUserText = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow literal text in JSX children's expressions and in attributes that are shown or announced",
    },
    messages: {
      literal: "`{{name}}` is shown or announced to the user: take its text from the catalog.",
      child: "This text is shown to the user: take it from the catalog.",
    },
    schema: [],
  },
  create(context) {
    return {
      JSXAttribute(node) {
        if (node.name.type !== "JSXIdentifier" || node.value === null) return;
        const name = node.name.name;
        if (!USER_TEXT_ATTRIBUTES.has(name) && !isButtonInputValue(node, name)) return;
        if (hasLiteralText(unbraced(node.value))) {
          context.report({ node, messageId: "literal", data: { name } });
        }
      },
      JSXExpressionContainer(node) {
        if (node.parent.type !== "JSXElement" && node.parent.type !== "JSXFragment") return;
        const expression = node.expression;
        // react/jsx-no-literals reports a literal that sits directly in the
        // braces. It misses one in parentheses, which this rule then reports.
        if (
          (expression.type === "Literal" || expression.type === "TemplateLiteral") &&
          context.sourceCode.getTokenBefore(expression)?.value === "{"
        ) {
          return;
        }
        if (hasLiteralText(expression)) context.report({ node, messageId: "child" });
      },
    };
  },
} satisfies Rule;

export default {
  meta: { name: "atlas" },
  rules: { "no-literal-user-text": noLiteralUserText },
};
