import {Node, Project, SourceFile, SyntaxKind} from "ts-morph";
import {RESERVED_WORDS} from "../reservedWords";

export class Stencil {
    // Для каждого файла храним своё множество использованных имён
    private fileUsedNames = new Map<string, Set<string>>();

    // Глобальный счетчик, для создания уникальных имен
    private globalFuncCounter = 1;

    constructor() {
        this.fileUsedNames.clear();
    }

    /**
     * Основная функция
     */
    run(
        protectedNames: Set<string>,
        sourceFile: SourceFile
    ) {
        // В рамках одного файла счетчик можно обнулить
        this.globalFuncCounter = 1;

        const renames = new Map<string, string>();
        const nameToType = new Map<string, "var" | "func">();

        const filePath = sourceFile.getFilePath();

        // Сбор имён для переименования
        sourceFile.forEachDescendant((node: Node) => {
            if (!Node.isIdentifier(node)) {
                return;
            }

            const name = node.getText();
            if (name.length <= 1 || protectedNames.has(name) || this.isObfuscated(name)) {
                return;
            }

            const parent = node.getParent();

            // Пропускаем параметры индексных сигнатур: { [key: string]: T }
            if (Node.isParameterDeclaration(parent)) {
                const grandParent = parent.getParent();
                if (grandParent && Node.isIndexSignatureDeclaration(grandParent)) {
                    return;
                }
            }

            // Пропускаем экспортируемые имена
            if (Node.isExportSpecifier(parent)) {
                // ExportSpecifier может иметь alias: export { a as b }
                // getNameNode() возвращает исходное имя (a), getAliasNode() — псевдоним (b)
                if (parent.getNameNode() === node || parent.getAliasNode() === node) {
                    return;
                }
            }

            // Пропускаем obj.classList, window.location и т.д.
            if (Node.isPropertyAccessExpression(parent) && parent.getNameNode() === node) {
                return;
            }

            // Пропускаем JSX-теги и импорты
            if (
                Node.isJsxOpeningElement(parent) ||
                Node.isJsxClosingElement(parent) ||
                Node.isJsxSelfClosingElement(parent) ||
                Node.isImportSpecifier(parent) ||
                Node.isExportSpecifier(parent) ||
                Node.isNamespaceImport(parent)
            ) {
                return;
            }

            // Переменные и параметры
            if (
                // Локальная переменная
                (Node.isVariableDeclaration(parent) && parent.getNameNode() === node) ||
                // Параметр функции
                (Node.isParameterDeclaration(parent) && parent.getNameNode() === node) ||
                // Приватное свойство КЛАССА (и не в protectedNames!)
                (Node.isPropertyDeclaration(parent) &&
                    parent.getNameNode() === node &&
                    (parent.hasModifier(SyntaxKind.PrivateKeyword) || name.startsWith("_"))
                )
            ) {
                nameToType.set(name, "var");
            }
            // Приватные методы
            else if (
                Node.isMethodDeclaration(parent) &&
                parent.getNameNode() === node &&
                parent.hasModifier(SyntaxKind.PrivateKeyword)
            ) {
                nameToType.set(name, "func");
            }
        });

        // Замена всех вхождений
        sourceFile.forEachDescendant((node) => {
            if (!Node.isIdentifier(node)) {
                return;
            }

            const name = node.getText();
            const type = nameToType.get(name);
            if (!type) {
                return;
            }

            const parent = node.getParent();

            // Пропускаем параметры индексных сигнатур: { [key: string]: T }
            if (Node.isParameterDeclaration(parent)) {
                const grandParent = parent.getParent();
                if (grandParent && Node.isIndexSignatureDeclaration(grandParent)) {
                    return;
                }
            }

            // Пропускаем obj.classList, window.location и т.д.
            if (Node.isPropertyAccessExpression(parent) && parent.getNameNode() === node) {
                return;
            }

            if (
                Node.isJsxOpeningElement(parent) ||
                Node.isJsxClosingElement(parent) ||
                Node.isImportSpecifier(parent)
            ) {
                return;
            }

            if (!renames.has(name)) {
                type === 'func'
                    ? renames.set(name, this.getNewFunctionName(name))
                    : renames.set(name, this.getNewVariableName(name, filePath));
            }
            node.replaceWithText(renames.get(name)!);
        });
    }

    /**
     * Получить список названий, которые нельзя менять
     */
    getProtectedNames(project: Project): Set<string> {
        const protectedNames = new Set<string>();
        for (const sourceFile of project.getSourceFiles()) {
            sourceFile.forEachDescendant((node) => {
                if (Node.isPropertyDeclaration(node) || Node.isMethodDeclaration(node)) {
                    const decorators = node.getDecorators();
                    for (const decorator of decorators) {
                        const expr = decorator.getExpression();
                        if (
                            Node.isCallExpression(expr)
                            && ["Prop", "Watch", "Method", "State"].includes(expr.getExpression().getText())
                        ) {
                            protectedNames.add(node.getName());
                        }
                    }
                }
            });

            // Защищаем все экспортируемые имена
            sourceFile.forEachDescendant(node => {
                if (Node.isExportSpecifier(node)) {
                    // Получаем исходное имя (до "as")
                    const nameNode = node.getNameNode();
                    if (Node.isIdentifier(nameNode)) {
                        protectedNames.add(nameNode.getText());
                    }
                }
            });
        }
        return protectedNames;
    }

    /**
     * Получаем нового название функции
     */
    private getNewFunctionName(originalName: string): string {
        return 'func' + this.globalFuncCounter++;
    }

    /**
     * Получить новое название переменной
     */
    private getNewVariableName(originalName: string, filePath: string): string {
        if (this.isObfuscated(originalName)) {
            return originalName;
        }

        let usedNames = this.fileUsedNames.get(filePath);
        if (!usedNames) {
            usedNames = new Set();
            this.fileUsedNames.set(filePath, usedNames);
        }

        // Берём первую букву в ВЕРХНЕМ регистре
        const firstChar = originalName.charAt(0).toUpperCase();
        if (!firstChar.match(/[A-Z]/)) {
            return this.getNextFallbackName(usedNames, 'varX');
        }

        // Пробуем: varA, varAb, varAbc
        const cleanName = originalName.replace(/[^a-zA-Z0-9]/g, '');
        for (let len = 1; len <= Math.min(3, cleanName.length); len++) {
            const suffix = cleanName.substring(0, len).replace(/^./, firstChar);
            const candidate = 'var' + suffix;
            if (!RESERVED_WORDS.has(candidate) && !usedNames.has(candidate)) {
                usedNames.add(candidate);
                return candidate;
            }
        }

        // Если не получилось — используем первую букву + цифры
        return this.getNextFallbackName(usedNames, 'var' + firstChar);
    }

    /**
     * Генерируем имя переменной
     */
    private getNextFallbackName(usedNames: Set<string>, prefix: string): string {
        let counter = 1;
        while (true) {
            const candidate = prefix + counter;
            if (!RESERVED_WORDS.has(candidate) && !usedNames.has(candidate)) {
                usedNames.add(candidate);
                return candidate;
            }
            counter++;
        }
    }

    /**
     * Проверяем, что уже обсфусцировано
     */
    private isObfuscated(name: string): boolean {
        // Считаем обфусцированным: varA, varAb, varInp, varA1, varB2, func1 и т.д.
        return (
            /^var[A-Z][a-zA-Z0-9]*$/.test(name) ||
            /^func\d+$/.test(name)
        );
    }
}
