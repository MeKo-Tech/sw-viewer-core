// Optional sample files that are not committed (company parts). Point SW_VIEWER_FIXTURES
// at a folder with the CAD-Viewer-Projekt test data (testdaten/solidworks); tests that
// need them skip otherwise.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const fixturesDir = process.env.SW_VIEWER_FIXTURES;

export const haveFixture = (name: string) => !!fixturesDir && existsSync(join(fixturesDir, name));

export const readFixture = (name: string) => {
  if (!fixturesDir) throw new Error("SW_VIEWER_FIXTURES not set");
  return new Uint8Array(readFileSync(join(fixturesDir, name)));
};

export const skipUnless = (...names: string[]) =>
  names.every(haveFixture) ? false : `fixtures missing (set SW_VIEWER_FIXTURES): ${names.join(", ")}`;

/** Parts with reference data: MeKo-Tech/Solidworks-File-Decoder, at SW_DECODER_REPO. */
const decoderRepo = process.env.SW_DECODER_REPO;
const decoderParts = decoderRepo ? join(decoderRepo, "testdaten") : "";

/** The decoder repo's parts by name, without extension; empty without the repo. */
export const decoderPartNames = (): string[] =>
  decoderParts && existsSync(decoderParts)
    ? readdirSync(decoderParts).filter((f) => /\.sldprt$/i.test(f)).map((f) => f.slice(0, -7))
    : [];

export const readDecoderPart = (name: string) => new Uint8Array(readFileSync(join(decoderParts, `${name}.SLDPRT`)));

/** A JSON file of reference values measured in SolidWorks (`tests/<name>.json`). */
export const readDecoderTruth = <T>(name: string): Record<string, T> =>
  JSON.parse(readFileSync(join(decoderRepo!, "tests", `${name}.json`), "utf8"));

export const skipWithoutDecoder = decoderPartNames().length ? false : "SW_DECODER_REPO not set";
