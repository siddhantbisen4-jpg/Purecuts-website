import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const query = searchParams.get("q") || "";

    if (!query.trim()) {
      return NextResponse.json({ success: true, results: [] });
    }

    const apiKey = process.env.GOOGLE_MAPS_API_KEY || process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "";

    // 1. Try Google Maps Geocoding search if key exists
    if (apiKey && !apiKey.includes("your_api_key")) {
      try {
        const googleUrl = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(
          query
        )}&components=country:IN&key=${apiKey}`;
        const res = await fetch(googleUrl);
        if (res.ok) {
          const gData = await res.json();
          if (gData.status === "OK" && gData.results && gData.results.length > 0) {
            const results = gData.results.slice(0, 5).map((item: any) => ({
              place_id: item.place_id,
              display_name: item.formatted_address,
              lat: String(item.geometry.location.lat),
              lon: String(item.geometry.location.lng),
            }));
            return NextResponse.json({ success: true, results, source: "google-maps" });
          }
        }
      } catch (gErr) {
        console.warn("Google Maps place search warning:", gErr);
      }
    }

    // 2. Fallback to OpenStreetMap Nominatim search
    try {
      const osmUrl = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
        query
      )}&countrycodes=in&limit=5&addressdetails=1`;
      const osmRes = await fetch(osmUrl, {
        headers: {
          "Accept-Language": "en",
          "User-Agent": "PureCuts-App/1.0",
        },
      });

      if (osmRes.ok) {
        const data = await osmRes.json();
        return NextResponse.json({ success: true, results: data || [], source: "nominatim" });
      }
    } catch (osmErr) {
      console.warn("Nominatim search fallback warning:", osmErr);
    }

    return NextResponse.json({ success: true, results: [] });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Search failed" },
      { status: 500 }
    );
  }
}

