import mongoose from "mongoose";

const MONGODB_URI = process.env.MONGODB_URI || "mongodb://localhost:27017/synthmon";

let isConnected = false;

export async function connectToDatabase(): Promise<void> {
  if (isConnected) {
    console.log("[MongoDB] Already connected");
    return;
  }

  try {
    await mongoose.connect(MONGODB_URI, {
      maxPoolSize: 20,
      minPoolSize: 2,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
      connectTimeoutMS: 10000,
    });
    isConnected = true;
    console.log("[MongoDB] Connected successfully to:", MONGODB_URI.replace(/\/\/.*@/, "//***@"));
  } catch (error) {
    console.error("[MongoDB] Connection error:", error);
    isConnected = false;
    throw error;
  }
}

export async function disconnectFromDatabase(): Promise<void> {
  if (!isConnected) return;
  
  try {
    await mongoose.disconnect();
    isConnected = false;
    console.log("[MongoDB] Disconnected");
  } catch (error) {
    console.error("[MongoDB] Disconnect error:", error);
  }
}

// Handle connection events
mongoose.connection.on("error", (err) => {
  console.error("[MongoDB] Connection error:", err);
  isConnected = false;
});

mongoose.connection.on("disconnected", () => {
  console.log("[MongoDB] Disconnected");
  isConnected = false;
});

mongoose.connection.on("reconnected", () => {
  console.log("[MongoDB] Reconnected");
  isConnected = true;
});

