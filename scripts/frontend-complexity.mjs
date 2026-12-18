import ts from 'typescript'

// Report the public names Vue exposes, not the number of declarations.
// Only top-level compiler macros count. Imported types require manual review.
function reviewContracts(file, tree, warnings) {
    const props = new Set(), events = new Set(), models = new Set(), exposed = new Set()
    const types = new Map(), constants = new Map()
    for (const node of tree.statements) {
        if (ts.isInterfaceDeclaration(node)) types.set(node.name.text, node)
        if (ts.isTypeAliasDeclaration(node)) types.set(node.name.text, node.type)
        if (ts.isVariableStatement(node) && (node.declarationList.flags & ts.NodeFlags.Const)) {
            for (const declaration of node.declarationList.declarations) {
                if (ts.isIdentifier(declaration.name)) constants.set(declaration.name.text, declaration.initializer)
            }
        }
    }

    function eventNames(type) {
        if (!type) return
        if (ts.isUnionTypeNode(type)) type.types.forEach(eventNames)
        if (ts.isLiteralTypeNode(type) && ts.isStringLiteralLike(type.literal)) events.add(type.literal.text)
    }

    // Follow only declarations contributing top-level keys, never payloads or nested fields.
    function collect(target, node, seen = new Set()) {
        if (!node || seen.has(node)) return
        seen.add(node)
        const visit = child => collect(target, child, seen)
        if (ts.isTypeReferenceNode(node)) return visit(types.get(node.typeName.getText(tree)))
        if (ts.isParenthesizedTypeNode(node)) return visit(node.type)
        if (ts.isIntersectionTypeNode(node)) return node.types.forEach(visit)
        if (ts.isIdentifier(node)) return visit(constants.get(node.text))
        if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node)) {
            return visit(node.expression)
        }

        let fields
        if (ts.isInterfaceDeclaration(node) || ts.isTypeLiteralNode(node)) {
            if (ts.isInterfaceDeclaration(node)) {
                for (const clause of node.heritageClauses ?? []) {
                    for (const base of clause.types) visit(types.get(base.expression.getText(tree)))
                }
            }
            fields = node.members
        } else if (ts.isObjectLiteralExpression(node)) fields = node.properties
        else if (ts.isArrayLiteralExpression(node)) fields = node.elements
        else return

        for (const field of fields) {
            if (ts.isSpreadAssignment(field) || ts.isSpreadElement(field)) visit(field.expression)
            else if (ts.isStringLiteralLike(field)) target.add(field.text)
            else if (field.name && (ts.isStringLiteralLike(field.name) || ts.isIdentifier(field.name))) target.add(field.name.text)
            else if (target === events && ts.isCallSignatureDeclaration(field)) eventNames(field.parameters[0]?.type)
        }
    }

    function inspectMacro(call) {
        if (!call) return
        while (ts.isAsExpression(call) || ts.isSatisfiesExpression(call) || ts.isParenthesizedExpression(call)) call = call.expression
        if (!ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) return
        const macro = call.expression.text
        const arg = call.arguments[0]
        if (macro === 'withDefaults') return inspectMacro(arg)
        if (macro === 'defineExpose') return collect(exposed, arg)
        if (macro === 'defineModel') {
            const name = arg && ts.isStringLiteralLike(arg) ? arg.text : 'modelValue'
            models.add(name)
            props.add(name)
            events.add('update:' + name)
            return
        }
        if (macro !== 'defineProps' && macro !== 'defineEmits') return
        const target = macro === 'defineProps' ? props : events
        collect(target, call.typeArguments?.[0])
        collect(target, arg)
    }

    for (const node of tree.statements) {
        if (ts.isExpressionStatement(node)) inspectMacro(node.expression)
        if (ts.isVariableStatement(node)) {
            for (const declaration of node.declarationList.declarations) inspectMacro(declaration.initializer)
        }
    }
    if (exposed.size > 10) warnings.push(file + ': review defineExpose (' + exposed.size + ' members)')
    const note = models.size ? ', including ' + models.size + ' defineModel' : ''
    for (const [name, size, limit] of [['defineProps', props.size, 10], ['defineEmits', events.size, 8]]) {
        if (size > limit) warnings.push(file + ': review ' + name + ' (' + size + ' members' + note + ')')
    }
}

export function reviewComplexity(file, source, tree, warnings, tables) {
    const vue = file.endsWith('.vue')
    const limit = vue ? 250 : file.startsWith('composables/') ? 200 : 0
    const lines = source.trimEnd().split('\n').length
    if (limit && lines > limit) warnings.push(file + ': review responsibilities (' + lines + ' lines)')

    if (vue) reviewContracts(file, tree, warnings)

    for (const statement of tree.statements) {
        if (!ts.isVariableStatement(statement)) continue
        for (const declaration of statement.declarationList.declarations) {
            let value = declaration.initializer
            if (!value) continue
            while (ts.isAsExpression(value) || ts.isSatisfiesExpression(value)) value = value.expression
            // Identical lookup tables such as the category → Lucide icon map.
            if (!ts.isObjectLiteralExpression(value) || value.properties.length < 5) continue
            if (!value.properties.every(p => ts.isPropertyAssignment(p) && ts.isIdentifier(p.name)
                && ts.isIdentifier(p.initializer))) continue
            const key = JSON.stringify(value.properties.map(p => [p.name.text, p.initializer.text]).sort())
            const location = file + '/' + declaration.name.getText(tree)
            if (tables.has(key)) warnings.push(location + ': repeated lookup table from ' + tables.get(key))
            else tables.set(key, location)
        }
    }
}

// Compare compiler tokens, not raw lines. Keep identifiers, literal values
// and punctuation so two different queries or conditions stay distinct.
export function reviewFunctionBody(node, tree, bodies, warnings) {
    if (!ts.isFunctionLike(node) || !node.body || !ts.isBlock(node.body)) return
    const tokens = []
    function collect(part) {
        if (ts.isToken(part)) tokens.push(part.getText(tree))
        else for (const child of part.getChildren(tree)) collect(child)
    }
    for (const statement of node.body.statements) collect(statement)
    if (tokens.length < 50) return
    const key = JSON.stringify(tokens)
    const line = tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1
    const location = tree.fileName + ':' + line
    if (bodies.has(key)) warnings.push(location + ': repeated function body from ' + bodies.get(key))
    else bodies.set(key, location)
}

// Vue compiler nodes before transforms. Preserve directive order, expressions,
// meaningful text and attributes. A repeated container gets one report.
const elementNode = 1, textNode = 2, commentNode = 3

export function reviewTemplate(file, template, templates, warnings) {
    if (!template?.ast || template.lang && template.lang !== 'html') return
    const candidates = []
    function visit(node) {
        if (node.type !== elementNode) return { count: 0, shape: node.loc.source }
        const item = { node }
        candidates.push(item)
        const children = node.children
            .filter(child => child.type !== commentNode && (child.type !== textNode || child.content.trim()))
            .map(visit)
        const count = 1 + children.reduce((sum, child) => sum + child.count, 0)
        const shape = node.tag === 'pre' ? node.loc.source
            : [node.tag, node.props.map(prop => prop.loc.source), children.map(child => child.shape)]
        if (count >= 4) item.key = JSON.stringify(shape)
        return { count, shape }
    }
    template.ast.children.forEach(visit)
    let reportedUntil = -1
    for (const { node, key } of candidates) {
        if (!key || node.loc.start.offset < reportedUntil) continue
        const location = file + ':' + node.loc.start.line
        if (!templates.has(key)) templates.set(key, location)
        else {
            warnings.push(location + ': repeated template fragment from ' + templates.get(key))
            reportedUntil = node.loc.end.offset
        }
    }
}
