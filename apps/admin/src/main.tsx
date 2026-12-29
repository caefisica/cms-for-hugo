import "@fontsource-variable/noto-sans";
import { createRoot } from "react-dom/client";
import "./defaults.css";
import { Access } from "./Access";

createRoot(document.getElementById("admin-root")!).render(<Access />);
