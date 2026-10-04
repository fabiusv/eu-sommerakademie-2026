export type FixtureEnvironment = {
  NODE_ENV?: string;
  ENABLE_WORLD_FIXTURES?: string;
  ENABLE_COMMUNITY_FIXTURES?: string;
};

function explicitlyEnabled(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === "true";
}

/** Fixtures are a development-only opt-in. Production always resolves both off. */
export function resolveExperienceFixtureFlags(environment: FixtureEnvironment): {
  world: boolean;
  community: boolean;
} {
  if (environment.NODE_ENV !== "development") return { world: false, community: false };

  return {
    world: explicitlyEnabled(environment.ENABLE_WORLD_FIXTURES),
    community: explicitlyEnabled(environment.ENABLE_COMMUNITY_FIXTURES),
  };
}
