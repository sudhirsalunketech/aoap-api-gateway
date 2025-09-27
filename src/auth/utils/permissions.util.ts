/**
 * Checks if a user's assigned permissions grant access to a route
 * that requires a specific set of permissions.
 *
 * @param userPermissions - An array of permissions assigned to the user (e.g., ['service1.*']).
 * @param requiredPermissions - An array of permissions required by the route (e.g., ['service1.resource.write']).
 * @returns {boolean} - True if the user has sufficient permissions, false otherwise.
 */
export function hasPermission(
  userPermissions: string[],
  requiredPermissions: string[],
): boolean {
  // If the route requires no specific permissions, access is granted.
  if (!requiredPermissions || requiredPermissions.length === 0) {
    return true;
  }

  // The user must have at least one permission that satisfies the route's requirements.
  return requiredPermissions.some((required) =>
    userPermissions.some((userPerm) => {
      // Handle wildcard permissions (e.g., 'service1.*')
      if (userPerm.endsWith('.*')) {
        const prefix = userPerm.slice(0, -1); // 'service1.*' becomes 'service1.'
        return required.startsWith(prefix);
      }
      // Handle exact permission match
      return userPerm === required;
    }),
  );
}
