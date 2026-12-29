import { createRoot } from "react-dom/client";
import "./defaults.css";
import { Workspace } from "./Workspace";

createRoot(document.getElementById("admin-root")!).render(<Workspace />);
