import "@fontsource-variable/noto-sans";
import { createRoot } from "react-dom/client";
import "./defaults.css";
import { Access } from "./Access";
import { applyTheme } from "./theme";

applyTheme();
createRoot(document.getElementById("admin-root")!).render(<Access />);
