/**
 * The environments the village can stand in, by name and by the label to show for them. Kept apart
 * from the environments themselves, and free of three.js, so that the settings can be checked
 * against it and a picker can list it without building anything. Each name here has an adapter in
 * ./styles of the same name (a test keeps the two in step).
 */

export const ENVIRONMENTS = [
  { name: 'mountains', label: 'Mountain valley' },
  { name: 'island', label: 'Island' },
  { name: 'city', label: 'City park' },
  { name: 'cloudCity', label: 'Floating cloud city' },
  { name: 'moon', label: 'The Moon' },
  { name: 'wasteland', label: 'Wasteland' },
] as const;

export type EnvironmentName = (typeof ENVIRONMENTS)[number]['name'];

export const ENVIRONMENT_NAMES: readonly EnvironmentName[] = ENVIRONMENTS.map((environment) => environment.name);

export const DEFAULT_ENVIRONMENT: EnvironmentName = 'mountains';

export function isEnvironmentName(value: unknown): value is EnvironmentName {
  return typeof value === 'string' && (ENVIRONMENT_NAMES as readonly string[]).includes(value);
}

export function environmentLabel(name: EnvironmentName): string {
  return ENVIRONMENTS.find((environment) => environment.name === name)!.label;
}
