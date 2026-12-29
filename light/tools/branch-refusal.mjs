// The one way the branch tool says no: a Refusal is printed and nothing further happens; any other error is a crash.
export class Refusal extends Error {}
export const refuse = (m) => { throw new Refusal(m); };
