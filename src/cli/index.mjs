import { resolve } from 'node:path';
import { PipelineError } from '../core/types.mjs';
import { runPipeline } from '../core/pipeline.mjs';

export const DEFAULT_CONFIG_PATH = 'config/pipeline.json';

export function parseArgs(argv) {
  const args = [...argv];
  const options = {
    input: null,
    output: null,
    strict: false,
    config: null,
    root: process.cwd(),
    help: false,
  };
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index];
    if (token === '--help' || token === '-h') {
      options.help = true;
      continue;
    }
    if (token === '--strict') {
      options.strict = true;
      continue;
    }
    const match = token.match(/^--(input|output|config|root)(?:=(.*))?$/);
    if (!match) {
      throw new PipelineError(`Unknown argument: ${token}`, 'INVALID_ARGUMENT');
    }
    const [, key, inlineValue] = match;
    const value = inlineValue ?? args[++index];
    if (value === undefined || value.startsWith('--')) {
      throw new PipelineError(`Missing value for --${key}`, 'MISSING_ARGUMENT_VALUE');
    }
    options[key] = value;
  }
  return options;
}

export function printUsage() {
  return [
    'Usage: node src/cli/index.mjs [options]',
    '',
    'Scan legacy Markdown files and generate a deterministic catalog.',
    '',
    'Options:',
    '  --input <path>    Input directory or Markdown file (default: config value ".")',
    '  --output <path>   Output catalog JSON path (default: config value)',
    '  --strict          Fail on unparseable filenames or invalid source content',
    '  --config <path>   Pipeline config JSON (default: config/pipeline.json)',
    '  --root <path>     Root directory for resolving relative paths (default: cwd)',
    '  -h, --help        Show this help text',
  ].join('\n');
}

export function main(argv = process.argv.slice(2), { stdout = console.log, stderr = console.error } = {}) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    stderr(`[pipeline] ${error.code}: ${error.message}`);
    stderr(printUsage());
    return 1;
  }
  if (options.help) {
    stdout(printUsage());
    return 0;
  }

  const root = resolve(options.root);
  const configPath = options.config ? resolve(root, options.config) : resolve(root, DEFAULT_CONFIG_PATH);
  try {
    const result = runPipeline({
      root,
      configPath,
      input: options.input,
      output: options.output,
      strict: options.strict,
    });
    stdout(JSON.stringify({
      count: result.catalog.count,
      output: result.outputPath,
      scanned: result.scanned,
      errors: result.errors,
      summary: result.catalog.summary,
    }, null, 2));
    return result.errors.length > 0 && options.strict ? 1 : 0;
  } catch (error) {
    const code = error instanceof PipelineError ? error.code : 'UNEXPECTED_ERROR';
    stderr(`[pipeline] ${code}: ${error.message}`);
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))) {
  process.exitCode = main();
}
