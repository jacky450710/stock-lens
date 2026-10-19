/** Source-controlled build identity. Never derive this from runtime/public env.
 * This branch produces Premium Locked artifacts only. Changing identity requires
 * a reviewed source change and a new build, not an environment toggle.
 */
export const DEPLOYMENT_IDENTITY = 'premium-locked-v2' as const;
