import { posix } from 'node:path'
import ts from 'typescript'

export interface ArchitectureRules {
  builtinNodeTypes: readonly string[]
  nodeImportAllowlist: readonly string[]
  categoryLiteralFiles?: readonly string[]
  nodeModuleRoot?: string
}

export interface ArchitectureViolation {
  file: string
  line: number
  message: string
}

function normalizeFile(file: string): string {
  return file.replace(/\\/g, '/').replace(/^\.\//, '')
}

function lineOf(sourceFile: ts.SourceFile, node: ts.Node): number {
  return sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1
}

function resolveRelative(fromFile: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return null
  const resolved = posix.normalize(posix.join(posix.dirname(fromFile), specifier))
  return resolved.replace(/^\.\//, '')
}

function stripExtension(value: string): string {
  return value.replace(/\.[cm]?[jt]sx?$/, '')
}

function isNodeModulePath(resolved: string, root: string): boolean {
  const normalizedRoot = root.endsWith('/') ? root : `${root}/`
  return resolved === root || resolved.startsWith(normalizedRoot)
}

function propertyNameText(name: ts.PropertyName): string | null {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) {
    return name.text
  }
  return null
}

function isInTypePosition(node: ts.Node): boolean {
  let current: ts.Node | undefined = node.parent
  while (current) {
    if (ts.isTypeNode(current)) return true
    if (ts.isSourceFile(current)) return false
    current = current.parent
  }
  return false
}

function isCallOrNewArgument(node: ts.Node): boolean {
  let current: ts.Node = node
  let parent = current.parent
  while (
    parent &&
    (ts.isParenthesizedExpression(parent) ||
      ts.isArrayLiteralExpression(parent) ||
      ts.isSpreadElement(parent))
  ) {
    current = parent
    parent = parent.parent
  }
  if (!parent || (!ts.isCallExpression(parent) && !ts.isNewExpression(parent))) return false
  const args = parent.arguments
  if (!args || !Array.from(args).includes(current as ts.Expression)) return false
  if (ts.isCallExpression(parent) && ts.isPropertyAccessExpression(parent.expression)) {
    const calleeName = parent.expression.name.text
    if (calleeName === 'addEventListener' || calleeName === 'removeEventListener') {
      return false
    }
  }
  return true
}

function collectModuleSpecifiers(sourceFile: ts.SourceFile): ts.StringLiteral[] {
  const specifiers: ts.StringLiteral[] = []
  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      specifiers.push(node.moduleSpecifier)
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
    ) {
      const argument = node.arguments[0]
      if (argument && ts.isStringLiteral(argument)) specifiers.push(argument)
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return specifiers
}

function frameworkImportViolations(
  file: string,
  sourceFile: ts.SourceFile,
  rules: ArchitectureRules,
): ArchitectureViolation[] {
  const violations: ArchitectureViolation[] = []
  const root = rules.nodeModuleRoot ?? 'nodes'
  for (const specifier of collectModuleSpecifiers(sourceFile)) {
    const resolved = resolveRelative(file, specifier.text)
    if (!resolved) continue
    if (isNodeModulePath(resolved, root)) {
      violations.push({
        file,
        line: lineOf(sourceFile, specifier),
        message: `Framework module must not import node bundle module "${specifier.text}".`,
      })
    }
  }
  return violations
}

function nodeImportViolations(
  file: string,
  sourceFile: ts.SourceFile,
  rules: ArchitectureRules,
): ArchitectureViolation[] {
  const violations: ArchitectureViolation[] = []
  const root = rules.nodeModuleRoot ?? 'nodes'
  const allowlist = new Set(rules.nodeImportAllowlist.map(stripExtension))
  for (const specifier of collectModuleSpecifiers(sourceFile)) {
    const resolved = resolveRelative(file, specifier.text)
    if (resolved && isNodeModulePath(resolved, root)) continue
    if (resolved && allowlist.has(stripExtension(resolved))) continue
    violations.push({
      file,
      line: lineOf(sourceFile, specifier),
      message: resolved
        ? `Node module must not import framework module "${resolved}" outside the permitted contract allowlist.`
        : `Node module must not import external package "${specifier.text}".`,
    })
  }
  return violations
}

function hardcodedTypeViolations(
  file: string,
  sourceFile: ts.SourceFile,
  rules: ArchitectureRules,
): ArchitectureViolation[] {
  const violations: ArchitectureViolation[] = []
  const builtIn = new Set(rules.builtinNodeTypes)
  const allowedCategoryFile = rules.categoryLiteralFiles?.map(normalizeFile).includes(file)

  const visit = (node: ts.Node): void => {
    if (
      (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      builtIn.has(node.text) &&
      !isInTypePosition(node)
    ) {
      const parent = node.parent
      const isPropertyName = ts.isPropertyAssignment(parent) && parent.name === node
      const categoryDeclaration =
        ts.isPropertyAssignment(parent) &&
        propertyNameText(parent.name) === 'category' &&
        parent.initializer === node
      const typeRegistration =
        ts.isPropertyAssignment(parent) &&
        propertyNameText(parent.name) === 'type' &&
        parent.initializer === node
      const comparison =
        ts.isBinaryExpression(parent) &&
        (parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
          parent.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
          parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken ||
          parent.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsToken) &&
        (parent.left === node || parent.right === node)

      const suspicious =
        !isPropertyName &&
        (categoryDeclaration
          ? !allowedCategoryFile
          : typeRegistration ||
            comparison ||
            ts.isCaseClause(parent) ||
            isCallOrNewArgument(node))

      if (suspicious) {
        violations.push({
          file,
          line: lineOf(sourceFile, node),
          message: `Framework module must not hardcode built-in node type identifier "${node.text}".`,
        })
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return violations
}

export function scanFrameworkSource(
  rawFile: string,
  sourceText: string,
  rules: ArchitectureRules,
): ArchitectureViolation[] {
  const file = normalizeFile(rawFile)
  const sourceFile = ts.createSourceFile(file, sourceText, ts.ScriptTarget.Latest, true)
  return [
    ...frameworkImportViolations(file, sourceFile, rules),
    ...hardcodedTypeViolations(file, sourceFile, rules),
  ]
}

export function scanNodeSource(
  rawFile: string,
  sourceText: string,
  rules: ArchitectureRules,
): ArchitectureViolation[] {
  const file = normalizeFile(rawFile)
  const sourceFile = ts.createSourceFile(file, sourceText, ts.ScriptTarget.Latest, true)
  return nodeImportViolations(file, sourceFile, rules)
}
