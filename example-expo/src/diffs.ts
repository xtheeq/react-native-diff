/**
 * Sample content for the demo app: a patch string and a full-file pair.
 */

export const samplePatch = [
  "diff --git a/src/demo/calc.ts b/src/demo/calc.ts",
  "index 1111111..2222222 100644",
  "--- a/src/demo/calc.ts",
  "+++ b/src/demo/calc.ts",
  "@@ -1,10 +1,8 @@",
  " export function calculateTotal(items: Item[]): number {",
  "-  let total = 0",
  "-  for (const item of items) {",
  "-    total += item.price",
  "-  }",
  "-  return total",
  "+  return items.reduce((sum, item) => sum + item.price, 0)",
  " }",
  "",
  "@@ -12,5 +10,4 @@",
  " export function formatName(user: User): string {",
  "-  return `${user.first} ${user.last}`",
  "+  return `${user.first} ${user.last}`.trim()",
  " }",
].join("\n");

export const oldContents = [
  "export interface Item { price: number }",
  "export interface User { first: string; last: string }",
  "",
  "export function calculateTotal(items: Item[]): number {",
  "  let total = 0",
  "  for (const item of items) {",
  "    total += item.price",
  "  }",
  "  return total",
  "}",
  "",
  "export function formatName(user: User): string {",
  "  return `${user.first} ${user.last}`",
  "}",
  "",
  "export const greeting = (user: User) => `Hello, ${user.first}!`;",
].join("\n");

export const newContents = [
  "export interface Item { price: number }",
  "export interface User { first: string; last: string }",
  "",
  "export function calculateTotal(items: Item[], discount = 0): number {",
  "  return items.reduce((sum, item) => sum + item.price, 0) - discount",
  "}",
  "",
  "export function formatName(user: User): string {",
  "  return `${user.first} ${user.last}`.trim()",
  "}",
  "",
  "export const greeting = (user: User) => `Hello, ${user.first} 👋`;",
].join("\n");