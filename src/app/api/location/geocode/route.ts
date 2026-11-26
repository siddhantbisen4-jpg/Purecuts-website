import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const lat = searchParams.get("lat");
    const lng = searchParams.get("lng") || searchParams.get("lon");

    if (!lat || !lng) {
      return NextResponse.json(
        { success: false, error: "Missing lat/lng query parameters." },
        { status: 400 }
      );
    }

    const apiKey = process.env.GOOGLE_MAPS_API_KEY || process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "";

    // 1. Try Google Maps Geocoding API if key is configured
    if (apiKey && !apiKey.includes("your_api_key")) {
      try {
        const googleUrl = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${apiKey}`;
        const res = await fetch(googleUrl);
        if (res.ok) {
          const data = await res.json();
          if (data.status === "OK" && data.results && data.results.length > 0) {
            const result = data.results[0];
            const components = result.address_components || [];

            let pincode = "";
            let city = "";
            let district = "";
            let state = "";
            let area = "";

            for (const comp of components) {
              const types: string[] = comp.types || [];
              if (types.includes("postal_code")) {
                pincode = comp.long_name.replace(/\D/g, "").slice(0, 6);
              } else if (types.includes("locality")) {
                city = comp.long_name;
              } else if (types.includes("administrative_area_level_2")) {
                district = comp.long_name;
              } else if (types.includes("administrative_area_level_1")) {
                state = comp.long_name;
              } else if (
                types.includes("sublocality") ||
                types.includes("sublocality_level_1") ||
                types.includes("neighborhood") ||
                types.includes("route")
              ) {
                if (!area) area = comp.long_name;
              }
            }

            const finalCity = city || district || "Pune";
            const fullAddress = result.formatted_address || `${area || finalCity}, ${state}`;

            return NextResponse.json({
              success: true,
              data: {
                pincode: pincode || (district.toLowerCase().includes("pune") ? "411001" : ""),
                city: finalCity,
                district: district || finalCity,
                state: state || "Maharashtra",
                areaName: area || finalCity,
                fullAddress,
                lat: parseFloat(lat),
                lng: parseFloat(lng),
                source: "google-maps",
              },
            });
          }
        }
      } catch (gErr) {
        console.warn("Google Maps reverse geocode warning:", gErr);
      }
    }

    // 2. Fallback to OpenStreetMap Nominatim
    try {
      const osmUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&addressdetails=1`;
      const osmRes = await fetch(osmUrl, {
        headers: {
          "Accept-Language": "en",
          "User-Agent": "PureCuts-App/1.0",
        },
      });

      if (osmRes.ok) {
        const osmData = await osmRes.json();
        const addr = osmData.address || {};

        const rawPostcode = (addr.postcode || "").replace(/\D/g, "").slice(0, 6);
        const city =
          addr.city ||
          addr.town ||
          addr.village ||
          addr.county ||
          addr.state_district ||
          "";
        const district = addr.state_district || addr.county || city;
        const state = addr.state || "";

        const area =
          addr.suburb ||
          addr.neighbourhood ||
          addr.residential ||
          addr.road ||
          addr.commercial ||
          city ||
          "Selected Location";

        const fullAddress = osmData.display_name || `${area}, ${city}, ${state}`;

        return NextResponse.json({
          success: true,
          data: {
            pincode: rawPostcode || "411001",
            city: city || district || "Pune",
            district: district || city || "Pune",
            state: state || "Maharashtra",
            areaName: area,
            fullAddress,
            lat: parseFloat(lat),
            lng: parseFloat(lng),
            source: "nominatim-fallback",
          },
        });
      }
    } catch (osmErr) {
      console.warn("Nominatim reverse geocode fallback warning:", osmErr);
    }

    // 3. Last-resort Pune coordinates default
    return NextResponse.json({
      success: true,
      data: {
        pincode: "411001",
        city: "Pune",
        district: "Pune",
        state: "Maharashtra",
        areaName: "Pune Central",
        fullAddress: "Pune, Maharashtra, India",
        lat: parseFloat(lat),
        lng: parseFloat(lng),
        source: "default",
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to reverse geocode" },
      { status: 500 }
    );
  }
}

