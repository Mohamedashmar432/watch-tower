import type { Express } from "express";
import { Client } from "./models/Client.js";

export function registerClientRoutes(app: Express) {
  // GET /api/clients — list all clients sorted by name
  app.get("/api/clients", async (_req, res) => {
    try {
      const clients = await Client.find({}).sort({ name: 1 }).lean();
      res.json(
        clients.map((c) => ({
          id: c.id,
          name: c.name,
          logoUrl: c.logoUrl ?? null,
          createdAt: c.createdAt,
        }))
      );
    } catch {
      res.status(500).json({ message: "Failed to fetch clients" });
    }
  });

  // POST /api/clients — create a client
  app.post("/api/clients", async (req, res) => {
    try {
      const { name, logoUrl } = req.body;
      if (!name?.trim()) {
        return res.status(400).json({ message: "name is required" });
      }
      const id = `client_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const client = new Client({ id, name: name.trim(), logoUrl: logoUrl ?? undefined });
      await client.save();
      res.status(201).json({
        id: client.id,
        name: client.name,
        logoUrl: client.logoUrl ?? null,
        createdAt: client.createdAt,
      });
    } catch (err: any) {
      if (err.code === 11000) {
        return res.status(409).json({ message: "Client name already exists" });
      }
      res.status(500).json({ message: "Failed to create client" });
    }
  });

  // PATCH /api/clients/:id — update a client (name and/or logoUrl)
  app.patch("/api/clients/:id", async (req, res) => {
    try {
      const { name, logoUrl } = req.body;
      const update: Record<string, any> = {};
      if (name?.trim()) update.name = name.trim();
      if (logoUrl !== undefined) update.logoUrl = logoUrl;
      if (Object.keys(update).length === 0) {
        return res.status(400).json({ message: "Nothing to update" });
      }
      const client = await Client.findOneAndUpdate(
        { id: req.params.id },
        update,
        { new: true }
      );
      if (!client) {
        return res.status(404).json({ message: "Client not found" });
      }
      res.json({ id: client.id, name: client.name, logoUrl: client.logoUrl ?? null, createdAt: client.createdAt });
    } catch (err: any) {
      if (err.code === 11000) {
        return res.status(409).json({ message: "Client name already exists" });
      }
      res.status(500).json({ message: "Failed to update client" });
    }
  });

  // DELETE /api/clients/:id — remove a client
  app.delete("/api/clients/:id", async (req, res) => {
    try {
      const client = await Client.findOneAndDelete({ id: req.params.id });
      if (!client) {
        return res.status(404).json({ message: "Client not found" });
      }
      res.json({ message: "Client deleted" });
    } catch {
      res.status(500).json({ message: "Failed to delete client" });
    }
  });
}
