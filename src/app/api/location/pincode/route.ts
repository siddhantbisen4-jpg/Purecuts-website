import { NextRequest, NextResponse } from "next/server";
import pincodes from "@/data/pincodes.json";

interface PincodeResult {
  pincode: string;
  city: string;
  district: string;
  state: string;
  area: string;
  source: string;
}

// In-memory cache for fast repeated lookups
const pincodeCache = new Map<string, PincodeResult>();

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const pin = (searchParams.get("pin") || searchParams.get("pincode") || "").trim().replace(/\D/g, "").slice(0, 6);

    if (!pin || pin.length !== 6) {
      return NextResponse.json(
        { success: false, error: "Please provide a valid 6-digit Indian pincode." },
        { status: 400 }
      );
    }

    // 1. Check in-memory cache
    if (pincodeCache.has(pin)) {
      return NextResponse.json({
        success: true,
        data: pincodeCache.get(pin),
      });
    }

    // 2. Check local static database (instant local response)
    const localEntry = pincodes[pin as keyof typeof pincodes];
    if (localEntry && localEntry.district && localEntry.state) {
      const result: PincodeResult = {
        pincode: pin,
        city: localEntry.district,
        district: localEntry.district,
        state: localEntry.state,
        area: localEntry.district,
        source: "local-database",
      };
      pincodeCache.set(pin, result);
      return NextResponse.json({ success: true, data: result });
    }

    const apiKey = process.env.GOOGLE_MAPS_API_KEY || process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "";

    // 3. Try Google Maps Geocoding API if key is available
    if (apiKey && !apiKey.includes("your_api_key")) {
      try {
        const googleUrl = `https://maps.googleapis.com/maps/api/geocode/json?components=postal_code:${pin}|country:IN&key=${apiKey}`;
        const res = await fetch(googleUrl);
        if (res.ok) {
          const gData = await res.json();
          if (gData.status === "OK" && gData.results && gData.results.length > 0) {
            const firstResult = gData.results[0];
            const components = firstResult.address_components || [];

            let city = "";
            let district = "";
            let state = "";
            let area = "";

            for (const comp of components) {
              const types: string[] = comp.types || [];
              if (types.includes("locality")) city = comp.long_name;
              else if (types.includes("administrative_area_level_2")) district = comp.long_name;
              else if (types.includes("administrative_area_level_1")) state = comp.long_name;
              else if (types.includes("sublocality") || types.includes("neighborhood")) area = comp.long_name;
            }

            const finalCity = city || district || "Pune";
            const result: PincodeResult = {
              pincode: pin,
              city: finalCity,
              district: district || finalCity,
              state: state || "Maharashtra",
              area: area || finalCity,
              source: "google-maps",
            };

            pincodeCache.set(pin, result);
            return NextResponse.json({ success: true, data: result });
          }
        }
      } catch (gErr) {
        console.warn("Google Maps Geocoding lookup warning:", gErr);
      }
    }

    // 4. Try India Post Postal Pincode API (100% Free, covers all 19,000+ Indian Pincodes)
    try {
      const indiaPostUrl = `https://api.postalpincode.in/pincode/${pin}`;
      const postRes = await fetch(indiaPostUrl, { next: { revalidate: 86400 } });
      if (postRes.ok) {
        const postData = await postRes.json();
        if (Array.isArray(postData) && postData[0]?.Status === "Success") {
          const offices = postData[0]?.PostOffice || [];
          if (offices.length > 0) {
            const primary = offices[0];
            const result: PincodeResult = {
              pincode: pin,
              city: primary.District || primary.Block || primary.Name || "Pune",
              district: primary.District || "Pune",
              state: primary.State || "Maharashtra",
              area: primary.Name || primary.District || "Selected Area",
              source: "india-post",
            };

            pincodeCache.set(pin, result);
            return NextResponse.json({ success: true, data: result });
          }
        }
      }
    } catch (postErr) {
      console.warn("India Post API lookup warning:", postErr);
    }

    // 5. Fallback if outside known list
    const isPuneRange = pin.startsWith("411") || pin.startsWith("412");
    const fallbackResult: PincodeResult = {
      pincode: pin,
      city: isPuneRange ? "Pune" : "Maharashtra",
      district: isPuneRange ? "Pune" : "Maharashtra",
      state: "Maharashtra",
      area: isPuneRange ? "Pune Region" : "India",
      source: "fallback",
    };

    return NextResponse.json({ success: true, data: fallbackResult });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to resolve pincode" },
      { status: 500 }
    );
  }
}

