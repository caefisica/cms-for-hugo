import "@fontsource-variable/noto-sans";
import { createRoot } from "react-dom/client";
import "./defaults.css";
import { Access } from "./Access";
import { languageCode } from "./interfaceText";
import { applyTheme } from "./theme";

document.documentElement.lang = languageCode;
applyTheme();
createRoot(document.getElementById("admin-root")!).render(<Access />);
