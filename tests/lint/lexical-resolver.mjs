import path from 'node:path';

/*
 * Test-only import resolver for the boundary proof in boundaries.test.ts.
 *
 * It places a relative import by its path alone and never looks at the disk, so the proof does not
 * depend on which files the skeleton happens to contain. Bare specifiers are left unresolved: the
 * boundaries plugin then treats them as npm packages or Node built-ins by name.
 *
 * eslint-module-utils loads resolvers with require(), which reads this ES module on Node 22.12+.
 */

export const interfaceVersion = 2;

/**
 * @param {string} source The import specifier as written.
 * @param {string} file Absolute path of the importing file.
 */
export const resolve = (source, file) => {
  if (!source.startsWith('.')) return { found: false };
  const target = path.resolve(path.dirname(file), source);
  return { found: true, path: path.extname(target) ? target : `${target}.ts` };
};
