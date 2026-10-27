import { describe, it, expect } from "vitest";
const { redactUri } = require("./db");

describe("redactUri", () => {
  it("hides credentials in an Atlas connection string", () => {
    expect(redactUri("mongodb+srv://user:s3cret@cluster0.x.mongodb.net/claims")).toBe(
      "mongodb+srv://***@cluster0.x.mongodb.net/claims"
    );
  });

  it("leaves a credential-free local URI unchanged", () => {
    expect(redactUri("mongodb://127.0.0.1:27017/claimassist")).toBe("mongodb://127.0.0.1:27017/claimassist");
  });
});
