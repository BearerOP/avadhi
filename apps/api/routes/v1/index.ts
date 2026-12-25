import { Router } from "express";
import websitesRouter from "./websites";
import statusPagesRouter from "./status-pages";
import projectsRouter from "./projects";
import incidentsRouter from "./incidents";
import orgsRouter from "./orgs";
import invitationsRouter from "./invitations";
import teamsRouter from "./teams";

const v1Router = Router();

v1Router.use("/org", orgsRouter);
v1Router.use("/team", teamsRouter);
v1Router.use("/invite", invitationsRouter);
v1Router.use("/website", websitesRouter);
v1Router.use("/project", projectsRouter);
v1Router.use("/incident", incidentsRouter);
v1Router.use("/status-page", statusPagesRouter);

export default v1Router;
