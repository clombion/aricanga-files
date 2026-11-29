/** The refusal of a tool run that did not finish, or that a check read whole refused. */

/** A tool run that did not finish. */
class ToolError extends Error {
  public override readonly name = 'ToolError';
}

export { ToolError };
