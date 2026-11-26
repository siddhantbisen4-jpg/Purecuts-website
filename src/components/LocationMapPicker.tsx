"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  MapPin,
  Crosshair,
  Search,
  Loader2,
  Check,
  Truck,
  Sparkles,
  AlertCircle,
  X,
} from "lucide-react";
import pincodes from "@/data/pincodes.json";

interface LocationMapPickerProps {
  initialPincode?: string;
  onLocationSelected: (locationData: {
    pincode: string;
    city: string;
    district: string;
    state: string;
    fullAddress: string;
    areaName: string;
    lat: number;
    lng: number;
  }) => void;
  onCancel?: () => void;
}

// Helper to dynamically load the official Google Maps JavaScript API
function loadGoogleMapsScript(apiKey: string): Promise<any> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined") return;

    if ((window as any).google?.maps) {
      resolve((window as any).google.maps);
      return;
    }

    const existing = document.getElementById("google-maps-js-sdk");
    if (existing) {
      existing.addEventListener("load", () => resolve((window as any).google.maps));
      existing.addEventListener("error", (e) => reject(e));
      return;
    }

    const script = document.createElement("script");
    script.id = "google-maps-js-sdk";
    script.src = `https://maps.googleapis.com/maps/api/js?key=${apiKey}&libraries=places`;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve((window as any).google.maps);
    script.onerror = (err) => reject(err);
    document.head.appendChild(script);
  });
}

export default function LocationMapPicker({
  initialPincode,
  onLocationSelected,
  onCancel,
}: LocationMapPickerProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const mapInstanceRef = useRef<any>(null);
  const markerRef = useRef<any>(null);

  // Wagholi / Pune (PureCuts Hub)
  const [coords, setCoords] = useState<{ lat: number; lng: number }>({
    lat: 18.5793,
    lng: 73.9814,
  });

  const [mapType, setMapType] = useState<"google" | "leaflet">("google");
  const [isMapReady, setIsMapReady] = useState(false);
  const [isLoadingAddress, setIsLoadingAddress] = useState(false);
  const [isDetectingGps, setIsDetectingGps] = useState(false);
  const [detectedAddress, setDetectedAddress] = useState<string>("");
  const [areaTitle, setAreaTitle] = useState<string>("");
  const [detectedPin, setDetectedPin] = useState<string>(initialPincode || "");
  const [detectedCity, setDetectedCity] = useState<string>("Pune");
  const [detectedState, setDetectedState] = useState<string>("Maharashtra");
  const [manualPinInput, setManualPinInput] = useState<string>(initialPincode || "");
  const [errorMessage, setErrorMessage] = useState<string>("");
  const [isPuneRegion, setIsPuneRegion] = useState<boolean>(true);

  // Fallback search state (if Google places autocomplete isn't used)
  const [searchQuery, setSearchQuery] = useState("");

  // Reverse geocode coordinate using Google Geocoding API endpoint
  const reverseGeocode = useCallback(async (lat: number, lng: number) => {
    setIsLoadingAddress(true);
    setErrorMessage("");

    try {
      const response = await fetch(`/api/location/geocode?lat=${lat}&lng=${lng}`);
      if (!response.ok) {
        throw new Error("Failed to fetch address details");
      }

      const resData = await response.json();
      if (resData.success && resData.data) {
        const d = resData.data;

        const rawPostcode = (d.pincode || "").replace(/\D/g, "").slice(0, 6);
        const city = d.city || d.district || "Pune";
        const state = d.state || "Maharashtra";
        const area = d.areaName || city || "Selected Location";
        const formattedAddress = d.fullAddress || `${area}, ${city}, ${state}`;

        setAreaTitle(area);
        setDetectedAddress(formattedAddress);
        setDetectedCity(city);
        setDetectedState(state);

        const isPune =
          city.toUpperCase().includes("PUNE") ||
          d.district?.toUpperCase().includes("PUNE") ||
          (rawPostcode.startsWith("411") || rawPostcode.startsWith("412"));

        setIsPuneRegion(isPune);

        if (rawPostcode && /^\d{6}$/.test(rawPostcode)) {
          setDetectedPin(rawPostcode);
          setManualPinInput(rawPostcode);
        } else if (isPune) {
          setDetectedPin("411001");
          setManualPinInput("411001");
        }
      }
    } catch (err) {
      console.error("Reverse geocoding error:", err);
      setErrorMessage("Could not load address for this point. You can still set your pincode.");
    } finally {
      setIsLoadingAddress(false);
    }
  }, []);

  // Initialize Map: Try Google Maps first, fallback to Leaflet if needed
  useEffect(() => {
    let isDestroyed = false;
    const apiKey =
      process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ||
      process.env.GOOGLE_MAPS_API_KEY ||
      "";

    const initMap = async () => {
      if (!mapContainerRef.current || isDestroyed) return;

      // 1. TRY OFFICIAL GOOGLE MAPS JAVASCRIPT API
      if (apiKey && !apiKey.includes("your_api_key")) {
        try {
          const google = await loadGoogleMapsScript(apiKey);
          if (isDestroyed || !mapContainerRef.current) return;

          const gMap = new google.maps.Map(mapContainerRef.current, {
            center: { lat: coords.lat, lng: coords.lng },
            zoom: 15,
            mapTypeControl: false,
            streetViewControl: false,
            fullscreenControl: false,
            zoomControl: true,
            zoomControlOptions: {
              position: google.maps.ControlPosition.RIGHT_BOTTOM,
            },
          });

          // Custom Purple SVG Pin Marker for Google Maps
          const gMarker = new google.maps.Marker({
            position: { lat: coords.lat, lng: coords.lng },
            map: gMap,
            draggable: true,
            title: "Delivery Location",
            animation: google.maps.Animation.DROP,
            icon: {
              path: "M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z",
              fillColor: "#795BCB",
              fillOpacity: 1,
              strokeWeight: 2,
              strokeColor: "#FFFFFF",
              scale: 2,
              anchor: new google.maps.Point(12, 22),
            },
          });

          mapInstanceRef.current = gMap;
          markerRef.current = gMarker;
          setMapType("google");
          setIsMapReady(true);

          // Listen to map click
          gMap.addListener("click", (e: any) => {
            const lat = e.latLng.lat();
            const lng = e.latLng.lng();
            gMarker.setPosition({ lat, lng });
            setCoords({ lat, lng });
            reverseGeocode(lat, lng);
          });

          // Listen to marker drag end
          gMarker.addListener("dragend", (e: any) => {
            const lat = e.latLng.lat();
            const lng = e.latLng.lng();
            setCoords({ lat, lng });
            reverseGeocode(lat, lng);
          });

          // Connect Google Places Autocomplete to the search input
          if (searchInputRef.current && google.maps.places) {
            const autocomplete = new google.maps.places.Autocomplete(
              searchInputRef.current,
              {
                componentRestrictions: { country: "in" },
                fields: ["geometry", "formatted_address", "name", "address_components"],
              }
            );

            autocomplete.addListener("place_changed", () => {
              const place = autocomplete.getPlace();
              if (place.geometry?.location) {
                const lat = place.geometry.location.lat();
                const lng = place.geometry.location.lng();
                gMap.panTo({ lat, lng });
                gMap.setZoom(16);
                gMarker.setPosition({ lat, lng });
                setCoords({ lat, lng });
                reverseGeocode(lat, lng);
              }
            });
          }

          reverseGeocode(coords.lat, coords.lng);
          autoDetectUserLocation(gMap, gMarker, "google");
          return;
        } catch (gErr) {
          console.warn("Google Maps init warning, falling back to clean OSM:", gErr);
        }
      }

      // 2. FALLBACK TO LEAFLET WITH OFFICIAL OPENSTREETMAP (NO CARTO WATERMARK)
      try {
        const L = (await import("leaflet")).default;
        if (isDestroyed || !mapContainerRef.current) return;

        if ((mapContainerRef.current as any)._leaflet_id) {
          delete (mapContainerRef.current as any)._leaflet_id;
        }

        const customPinIcon = L.divIcon({
          className: "custom-purecuts-pin",
          html: `
            <div style="position: relative; display: flex; flex-direction: column; align-items: center; cursor: grab; transform: translate(-50%, -100%);">
              <div style="
                width: 38px;
                height: 38px;
                background: linear-gradient(135deg, #795BCB 0%, #5B3EA6 100%);
                border: 3px solid #ffffff;
                border-radius: 50% 50% 50% 0;
                transform: rotate(-45deg);
                box-shadow: 0 8px 20px rgba(121, 91, 203, 0.45);
                display: flex;
                align-items: center;
                justify-content: center;
              ">
                <div style="width: 14px; height: 14px; background: #ffffff; border-radius: 50%; transform: rotate(45deg);"></div>
              </div>
            </div>
          `,
          iconSize: [0, 0],
          iconAnchor: [0, 0],
        });

        const lMap = L.map(mapContainerRef.current, {
          center: [coords.lat, coords.lng],
          zoom: 14,
          zoomControl: false,
        });

        // Use Official OpenStreetMap tiles (FREE, NO WATERMARK, NO CARTO)
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
          maxZoom: 19,
        }).addTo(lMap);

        L.control.zoom({ position: "bottomright" }).addTo(lMap);

        const lMarker = L.marker([coords.lat, coords.lng], {
          icon: customPinIcon,
          draggable: true,
        }).addTo(lMap);

        mapInstanceRef.current = lMap;
        markerRef.current = lMarker;
        setMapType("leaflet");
        setIsMapReady(true);

        lMap.on("click", (e: any) => {
          const { lat, lng } = e.latlng;
          lMarker.setLatLng([lat, lng]);
          setCoords({ lat, lng });
          reverseGeocode(lat, lng);
        });

        lMarker.on("dragend", (e: any) => {
          const pos = e.target.getLatLng();
          setCoords({ lat: pos.lat, lng: pos.lng });
          reverseGeocode(pos.lat, pos.lng);
        });

        reverseGeocode(coords.lat, coords.lng);
        autoDetectUserLocation(lMap, lMarker, "leaflet");
      } catch (lErr) {
        console.error("Leaflet init error:", lErr);
      }
    };

    initMap();

    return () => {
      isDestroyed = true;
      if (mapType === "leaflet" && mapInstanceRef.current?.remove) {
        try {
          mapInstanceRef.current.remove();
        } catch {}
      }
      mapInstanceRef.current = null;
      markerRef.current = null;
    };
  }, []);

  // Helper for GPS Auto-detection
  const autoDetectUserLocation = (
    mapObj: any,
    markerObj: any,
    type: "google" | "leaflet"
  ) => {
    if (!navigator.geolocation) return;
    setIsDetectingGps(true);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsDetectingGps(false);
        const userLat = pos.coords.latitude;
        const userLng = pos.coords.longitude;

        setCoords({ lat: userLat, lng: userLng });

        if (type === "google") {
          mapObj.panTo({ lat: userLat, lng: userLng });
          mapObj.setZoom(16);
          markerObj.setPosition({ lat: userLat, lng: userLng });
        } else {
          mapObj.flyTo([userLat, userLng], 16);
          markerObj.setLatLng([userLat, userLng]);
        }

        reverseGeocode(userLat, userLng);
      },
      (err) => {
        console.warn("GPS request warning:", err.message);
        setIsDetectingGps(false);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  // User clicks "Locate Me" button to re-trigger GPS
  const handleLocateMe = () => {
    if (!navigator.geolocation) {
      setErrorMessage("Geolocation is not supported by your browser.");
      return;
    }

    setIsDetectingGps(true);
    setErrorMessage("");

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsDetectingGps(false);
        const userLat = pos.coords.latitude;
        const userLng = pos.coords.longitude;

        setCoords({ lat: userLat, lng: userLng });

        if (mapType === "google" && mapInstanceRef.current && markerRef.current) {
          mapInstanceRef.current.panTo({ lat: userLat, lng: userLng });
          mapInstanceRef.current.setZoom(16);
          markerRef.current.setPosition({ lat: userLat, lng: userLng });
        } else if (mapInstanceRef.current && markerRef.current) {
          mapInstanceRef.current.flyTo([userLat, userLng], 16);
          markerRef.current.setLatLng([userLat, userLng]);
        }

        reverseGeocode(userLat, userLng);
      },
      (err) => {
        setIsDetectingGps(false);
        if (err.code === err.PERMISSION_DENIED) {
          setErrorMessage("Location permission denied. Please click on the map to choose your doorstep.");
        } else {
          setErrorMessage("Unable to retrieve device GPS. Please pick your location on the map.");
        }
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  // Confirm and set location
  const handleConfirmLocation = () => {
    const pinToUse = manualPinInput.trim() || detectedPin.trim();

    if (!pinToUse || !/^\d{6}$/.test(pinToUse)) {
      setErrorMessage("Please enter or verify a valid 6-digit delivery pincode.");
      return;
    }

    const locationInfo = pincodes[pinToUse as keyof typeof pincodes];
    const city = detectedCity || locationInfo?.district || (isPuneRegion ? "Pune" : "Maharashtra");
    const district = locationInfo?.district || detectedCity || "Pune";
    const state = locationInfo?.state || detectedState || "Maharashtra";

    onLocationSelected({
      pincode: pinToUse,
      city,
      district,
      state,
      fullAddress: detectedAddress || `${areaTitle}, ${city}`,
      areaName: areaTitle || city,
      lat: coords.lat,
      lng: coords.lng,
    });
  };

  return (
    <div className="relative w-full flex flex-col bg-white rounded-2xl overflow-hidden shadow-2xl border border-slate-100">
      {/* Top Map Header & Google Places Search Bar */}
      <div className="p-3.5 sm:p-4 bg-white border-b border-slate-100 flex flex-col gap-2.5 z-10">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-[#795BCB]/10 text-[#795BCB] flex items-center justify-center shrink-0">
              <MapPin className="w-4 h-4 text-[#795BCB]" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 leading-tight">
                Select Delivery Location
              </h3>
              <p className="text-[11px] text-slate-500">
                Click anywhere on the map or drag the pin to your doorstep
              </p>
            </div>
          </div>

          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="p-1.5 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Google Places Search Box */}
        <div className="relative">
          <div className="relative flex items-center">
            <Search className="absolute left-3 w-4 h-4 text-slate-400 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search area, colony, landmark in Pune & India..."
              className="w-full pl-9 pr-9 py-2 rounded-xl bg-slate-50 hover:bg-slate-100/70 focus:bg-white border border-slate-200 focus:border-[#795BCB] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#795BCB]/20 transition"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Map Canvas Container */}
      <div className="relative w-full h-[280px] sm:h-[340px] bg-slate-100">
        <div ref={mapContainerRef} className="w-full h-full z-0" />

        {/* Floating "Locate Me" Button */}
        <button
          type="button"
          onClick={handleLocateMe}
          disabled={isDetectingGps}
          title="Use my current GPS location"
          className="absolute top-3 right-3 z-[400] flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/95 hover:bg-white text-slate-800 hover:text-[#795BCB] shadow-md border border-slate-200 text-xs font-bold transition hover:shadow-lg backdrop-blur-sm disabled:opacity-75 cursor-pointer"
        >
          {isDetectingGps ? (
            <Loader2 className="w-4 h-4 text-[#795BCB] animate-spin" />
          ) : (
            <Crosshair className="w-4 h-4 text-[#795BCB]" />
          )}
          <span>{isDetectingGps ? "Detecting GPS..." : "Locate Me"}</span>
        </button>

        {/* Map Drag Hint Pill */}
        <div className="absolute top-3 left-3 z-[400] pointer-events-none">
          <span className="px-2.5 py-1 rounded-full bg-slate-900/80 backdrop-blur-sm text-white text-[10px] font-semibold tracking-wide shadow-sm flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
            Tap map or drag pin to adjust
          </span>
        </div>
      </div>

      {/* Bottom Selected Location Preview */}
      <div className="p-3.5 sm:p-4 bg-slate-50/80 border-t border-slate-200/80 flex flex-col gap-3">
        {errorMessage && (
          <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        <div className="flex items-start justify-between gap-3 bg-white p-3 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-start gap-2.5 flex-1 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#795BCB] text-white flex items-center justify-center shrink-0 mt-0.5">
              <MapPin className="w-4 h-4" />
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-xs sm:text-sm font-black text-slate-900 truncate">
                  {isLoadingAddress ? "Locating selected area..." : areaTitle || "Selected Location"}
                </h4>

                {isPuneRegion && (
                  <span className="px-2 py-0.5 rounded-md bg-purple-100 text-[#795BCB] font-extrabold text-[10px] flex items-center gap-1">
                    <Sparkles className="w-2.5 h-2.5" /> Pune Hub
                  </span>
                )}
              </div>

              <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                {isLoadingAddress
                  ? "Fetching address details from map..."
                  : detectedAddress || "Pune, Maharashtra"}
              </p>
            </div>
          </div>

          {/* Pincode display & edit */}
          <div className="flex flex-col items-end shrink-0">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
              Pincode
            </span>
            <div className="flex items-center gap-1 mt-0.5">
              <input
                type="text"
                maxLength={6}
                value={manualPinInput}
                onChange={(e) => {
                  const val = e.target.value.replace(/\D/g, "").slice(0, 6);
                  setManualPinInput(val);
                  setDetectedPin(val);
                }}
                placeholder="6-digit"
                className="w-18 px-1.5 py-1 text-center font-black text-xs sm:text-sm bg-slate-100 rounded-md border border-slate-300 focus:bg-white focus:border-[#795BCB] focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Region & Dispatch Info */}
        <div className="flex items-center justify-between text-[11px] text-slate-600 px-1">
          <div className="flex items-center gap-1.5">
            <Truck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>
              {isPuneRegion
                ? "⚡ Express Wagholi / Pune doorstep delivery available"
                : "🚚 Pan-India standard shipping available"}
            </span>
          </div>
        </div>

        {/* Confirm and Set Location Button */}
        <div className="flex gap-2">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 font-bold text-xs transition cursor-pointer"
            >
              Back
            </button>
          )}

          <button
            type="button"
            onClick={handleConfirmLocation}
            disabled={isLoadingAddress}
            className="flex-1 py-2.5 px-4 rounded-xl bg-[#795BCB] hover:bg-[#6246B0] text-white font-extrabold text-xs sm:text-sm shadow-md hover:shadow-lg transition flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
          >
            {isLoadingAddress ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Locating address...</span>
              </>
            ) : (
              <>
                <Check className="w-4 h-4" />
                <span>
                  Confirm & Set Location {detectedPin ? `(${detectedPin})` : ""}
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
