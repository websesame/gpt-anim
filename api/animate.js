// Serverless function: POST /api/animate  { imageUrl, prompt, seconds? }
export default async function handler(req, res) {
  try {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return res.status(405).json({ error: "Method Not Allowed" });
    }

    const { imageUrl, prompt, seconds = 4 } = req.body || {};
    if (!imageUrl || !prompt) {
      return res.status(400).json({ error: "imageUrl and prompt required" });
    }

    const duration = Math.max(1, Math.min(10, Number(seconds) || 4));

    // 1) Start a Pika job
    const start = await fetch("https://api.pika.art/v1/videos", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${process.env.PIKA_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: "pika-1.0",        // cheapest 720p tier
        resolution: "720p",
        duration,
        image_url: imageUrl,
        prompt
      })
    });

    if (!start.ok) {
      const errTxt = await start.text();
      return res.status(start.status).json({ error: errTxt });
    }
    const job = await start.json();         // { id, status, ... }
    const jobId = job?.id;
    if (!jobId) return res.status(500).json({ error: "No job id returned" });

    // 2) Poll status until ready
    let tries = 0, videoUrl = null;
    while (tries < 30) { // ~60s max (2s per poll)
      const r = await fetch(`https://api.pika.art/v1/videos/${jobId}`, {
        headers: { "Authorization": `Bearer ${process.env.PIKA_API_KEY}` }
      });
      if (!r.ok) {
        const t = await r.text();
        return res.status(500).json({ error: t });
      }
      const s = await r.json(); // expect { status: "succeeded" | "failed" | ... , output: { url } }
      if (s.status === "succeeded" && s.output?.url) { videoUrl = s.output.url; break; }
      if (s.status === "failed") return res.status(500).json({ error: "Generation failed" });
      await new Promise(d => setTimeout(d, 2000));
      tries++;
    }
    if (!videoUrl) return res.status(504).json({ error: "Timed out waiting for video" });
    return res.status(200).json({ video_url: videoUrl });
  } catch (e) {
    return res.status(500).json({ error: e.message || String(e) });
  }
}
