import { mount } from "svelte";
import "./app.css";
import App from "./App.svelte";
import PublicPage from "./components/PublicPage.svelte";

// /p/<token> is the read-only page of a public link: no sign-in, no app shell, no store
const token = location.pathname.match(/^\/p\/([\w-]{1,100})\/?$/)?.[1];
const target = document.getElementById("app")!;
if (token) mount(PublicPage, { target, props: { token } });
else mount(App, { target });
