import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import mongoose from "mongoose";
import { startDatabase, stopDatabase } from "./helpers";

before(startDatabase);
after(stopDatabase);

/**
 * Regression: Next.js evaluates the models module once per server layer
 * (route handlers and Server Components) in the same process. The model
 * helper used to replace an existing model with deleteModel(), which also
 * unregisters its collection; models from the first evaluation then never
 * left "buffering" when the connection opened, and every query timed out.
 */
describe("model registration", () => {
  test("registering a model twice reuses it, and the first registration still works after connecting", async () => {
    const { model, opts, Schema } = await import("@/lib/db/models/_define");
    const schema = () => new Schema({ label: { type: String, required: true } }, opts("regression_model_probe", { bufferTimeoutMS: 2000 }));

    // Two evaluations of a models module, both before the connection opens.
    const first = model("RegressionModelProbe", schema());
    const second = model("RegressionModelProbe", schema());
    assert.equal(second, first, "the second registration must return the existing model");
    assert.equal(mongoose.connection.collections.regression_model_probe, first.collection, "the first model's collection must stay registered with the connection");

    const { connectDb, getNativeDb } = await import("@/lib/db/connection");
    await connectDb();
    await (await getNativeDb()).createCollection("regression_model_probe").catch(() => {});

    // Before the fix this rejected with "buffering timed out".
    await first.create({ label: "first" });
    assert.equal(await second.countDocuments({ label: "first" }), 1);
  });
});
