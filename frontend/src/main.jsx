import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./styles.css";
import "./skin.css";
import "./themes/panda.css";
import "./landing.css";
import "./auth.css";
import { BRAND } from "./mascot.config.js";

document.documentElement.dataset.brand = BRAND.id;

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App landing />
  </React.StrictMode>
);
