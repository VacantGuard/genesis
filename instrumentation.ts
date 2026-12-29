export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startMenuTextClock } = await import("./src/lib/menu-schedule");
  startMenuTextClock();
  try {
    const { ensureRewards } = await import("./src/lib/rewards");
    ensureRewards();
  } catch (error) {
    console.error("Rewards tables were not created", error);
  }
}
