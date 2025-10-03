import process from "process";
import {colorize} from "colorize-node";

/**
 * Вывод помоши
 */
function showHelp() {
    console.log(`
Usage: npx ts-node -- --src=<srcPath> -dest=<destPath>

Arguments:
  --src         Source path
  --dest        Destination path
  -h, --help    Help information
`
    );
}

interface IArgs {
    src: string | null,
    dest: string | null,
}

/**
 * Парсинг входных аргументов
 */
function processArgs(args: any[], showArgs: boolean = false): IArgs {
    const argsParams: IArgs = {
        src: null,
        dest: null,
    };

    let i = 0;
    while (i < args.length) {
        const arg: string = args[i];
        const [argName, argValue] = arg.split('=');

        switch (argName) {
            case '--src':
                argsParams.src = argValue ?? null;
                break;

            case '--dest':
                argsParams.dest = argValue ?? null;
                break;

            case '-h':
            case '--help':
                showHelp();
                process.exit(0);
        }
        i++;
    }

    if (showArgs) {
        const outArgs = [
            colorize.gray('Arguments:'),
            ...Object.keys(argsParams).map((key: string): string => {
                const v = (argsParams as unknown as {[prop: string]: any})[key];
                return `    ${colorize.gray(key)}: ${v}`;
            }),
            ''
        ].join('\n');
        console.log(outArgs);
    }

    return argsParams;
}

export { processArgs, type IArgs };
