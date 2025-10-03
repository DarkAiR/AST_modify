// @ts-ignore: Unreachable code detected

import path from "path";
import {Project} from "ts-morph";
import {Stencil} from "./classes/stencil";
import {processArgs} from "./parseArgs";
import process from "process";
import {colorize} from "colorize-node";

const args = processArgs(process.argv.slice(2), true);
const srcPath = args.src;
let dstPath = args.dest;
if (!srcPath) {
    console.log(colorize.redBright('<src> is not specified'));
    process.exit(1);
}
if (!dstPath) {
    console.log(colorize.yellow('<dest> is not specified. <src> will be used insted'));
    dstPath = srcPath;
}


// if (!dstPath) {
//     console.log(colorize.redBright('<dest> is not specified'));
//     process.exit(1);
// }
// if (srcPath === dstPath) {
//     console.log(colorize.redBright('<src> does not can be equal of <dest>'));
//     process.exit(1);
// }

(async () => {
    const rootPath = process.cwd();

    const project = new Project();
    project.addSourceFilesAtPaths([
        `${srcPath}/**/*.{ts,tsx}`,
        `!${srcPath}/**/*.{d.ts,e2e.ts,spec.tsx}`,
    ]);

    const astStencil: Stencil = new Stencil();

    const protectedNames = astStencil.getProtectedNames(project);

    for (const originalFile of project.getSourceFiles()) {
        const relativePath = path.relative(rootPath, originalFile.getFilePath());
        const newRelativePath = relativePath.replace(
            new RegExp(`^${srcPath.replace(/[/\\]/g, path.sep)}`),
            dstPath
        );
        const newAbsolutePath = path.resolve(rootPath, newRelativePath);

        // Создаём копию в новом месте
        const newFile = project.createSourceFile(
            newAbsolutePath,
            originalFile.getFullText(),
            { overwrite: true }
        );

        astStencil.run(protectedNames, newFile);
    }

    await project.save();
    console.log(`Obfuscation complited. The result is in ./${dstPath}/`);
})();
