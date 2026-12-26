import { addons } from "storybook/manager-api";
import { create } from "storybook/theming/create";

// The published stories sit one level below the examples; the brand is the way back.
addons.setConfig({
  theme: create({
    base: "light",
    brandTitle: "← Timeline Editor examples",
    brandUrl: "../",
    brandTarget: "_self",
  }),
});
