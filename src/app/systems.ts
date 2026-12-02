/**
 * The hand-made system files under src/systems, found at build time. Systems are data (hard
 * rule 9): a system is known by the id inside its file. Step 1 flies one, the home system.
 */
import { CONFIG } from '../core/config';
import type { System } from '../core/types';
import { loadSystem } from '../core/validate';

const SYSTEM_FILES: Readonly<Record<string, unknown>> = import.meta.glob('../systems/*.json', {
  eager: true,
  import: 'default',
});

/** The id of the home system, the one a new game starts in. */
export const HOME_SYSTEM_ID = 'home';

/**
 * Loads, validates and compiles the system with this id. Throws an Error that names the system
 * and every error the validator found when it is missing or does not pass: the boot shows it.
 */
export function compileSystemById(id: string): System {
  const raw = Object.values(SYSTEM_FILES).find(
    (doc) => (doc as { id?: unknown } | null)?.id === id,
  );
  if (raw === undefined) throw new Error(`There is no system "${id}"`);
  const result = loadSystem(raw, CONFIG);
  if (!result.ok) {
    const problems = result.issues
      .filter((issue) => issue.severity === 'error')
      .map((issue) => `${issue.path.join('.') || '(top)'}: ${issue.message}`)
      .join('; ');
    throw new Error(`The system "${id}" does not load: ${problems}`);
  }
  return result.system;
}
