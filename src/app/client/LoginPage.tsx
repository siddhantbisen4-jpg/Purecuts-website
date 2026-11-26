"use client";

import React, { FormEvent, useState, useRef, useEffect } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";

import {
  Phone,
  MapPin,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  ShieldCheck,
  KeyRound,
  Sparkles,
} from "lucide-react";

import logo from "../../image/purecuts_logo_no_bg-cropped.png";
import { useStore } from "@/context/StoreContext";
import { auth, db, isFirebaseConfigured } from "@/lib/firebase";
import {
  RecaptchaVerifier,
  signInWithPhoneNumber,
  ConfirmationResult,
} from "firebase/auth";
import { doc, getDoc, setDoc } from "firebase/firestore";

type LoginMode = "signin" | "forgot";

export function LoginPage({ onNavigate }: { onNavigate?: (href: string) => void } = {}) {
  const router = useRouter();

  const {
    showToast,
    pincode: savedPincode,
    setPincode,
  } = useStore();

  // --------------------------------------------------
  // STATE
  // --------------------------------------------------

  const [mode, setMode] = useState<LoginMode>("signin");

  const [mobile, setMobile] = useState("");
  const [otp, setOtp] = useState("");

  // Auto-prefill pincode from Store context or localStorage, default to 411001
  const [pincodeValue, setPincodeValue] = useState(
    savedPincode ||
      (typeof window !== "undefined"
        ? localStorage.getItem("purecuts_pincode") || ""
        : "") ||
      "411001"
  );
  const [pincodeCity, setPincodeCity] = useState("Pune");

  const [otpSent, setOtpSent] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);
  const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);

  const [loading, setLoading] = useState(false);

  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  // Clean up reCAPTCHA verifier on unmount
  useEffect(() => {
    return () => {
      try {
        if (recaptchaVerifierRef.current) {
          recaptchaVerifierRef.current.clear();
          recaptchaVerifierRef.current = null;
        }
      } catch {}
    };
  }, []);

  // --------------------------------------------------
  // COUNTDOWN TIMER FOR RESEND OTP
  // --------------------------------------------------
  useEffect(() => {
    if (countdown > 0) {
      const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [countdown]);

  // Sync pincode city preview when pincode changes
  useEffect(() => {
    if (pincodeValue && pincodeValue.length === 6) {
      fetch(`/api/location/pincode?pin=${pincodeValue}`)
        .then((r) => r.json())
        .then((res) => {
          if (res?.success && res?.data?.city) {
            setPincodeCity(res.data.city);
          }
        })
        .catch(() => {});
    }
  }, [pincodeValue]);

  // --------------------------------------------------
  // QUICK LOCAL DEMO TEST CREDENTIALS
  // --------------------------------------------------
  const handleFillTestCredentials = () => {
    setMobile("9876543210");
    setOtp("123456");
    setPincodeValue("411001");
    setOtpSent(true);
    setSuccessMessage("Test credentials auto-filled. Click 'Sign In' to continue!");
    setError("");
  };

  // --------------------------------------------------
  // MOBILE NUMBER VALIDATION
  // --------------------------------------------------
  const handleMobileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value.replace(/\D/g, "").slice(0, 10);
    setMobile(value);

    if (otpSent) {
      setOtpSent(false);
      setOtp("");
      setCountdown(0);
      setConfirmationResult(null);
    }

    setError("");
    setSuccessMessage("");
  };

  // --------------------------------------------------
  // OTP INPUT
  // --------------------------------------------------
  const handleOtpChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value.replace(/\D/g, "").slice(0, 6);
    setOtp(value);
    setError("");
  };

  // --------------------------------------------------
  // PINCODE INPUT
  // --------------------------------------------------
  const handlePincodeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value.replace(/\D/g, "").slice(0, 6);
    setPincodeValue(value);
    setError("");
  };

  // --------------------------------------------------
  // SEND OTP
  // --------------------------------------------------
  const handleSendOtp = async () => {
    setError("");
    setSuccessMessage("");

    if (!mobile.trim()) {
      setError("Please enter your mobile number.");
      return;
    }

    if (mobile.length !== 10) {
      setError("Please enter a valid 10-digit mobile number.");
      return;
    }

    try {
      setLoading(true);

      // Attempt Firebase Phone Auth if configured
      if (auth && isFirebaseConfigured) {
        try {
          if (!recaptchaVerifierRef.current) {
            recaptchaVerifierRef.current = new RecaptchaVerifier(
              auth,
              "recaptcha-container",
              {
                size: "invisible",
                callback: () => {},
              }
            );
          }

          const confirmation = await signInWithPhoneNumber(
            auth,
            `+91${mobile.trim()}`,
            recaptchaVerifierRef.current
          );

          setConfirmationResult(confirmation);
          setOtpSent(true);
          setCountdown(30);
          setOtp("");
          setSuccessMessage(`OTP sent via SMS to +91 ${mobile.trim()}!`);
          return;
        } catch (firebaseErr: any) {
          console.warn(
            "Firebase Phone Auth encountered error, falling back to server OTP:",
            firebaseErr?.code,
            firebaseErr?.message
          );
          // Clean up verifier so subsequent attempts don't get stuck
          try {
            if (recaptchaVerifierRef.current) {
              recaptchaVerifierRef.current.clear();
              recaptchaVerifierRef.current = null;
            }
          } catch {}
          setConfirmationResult(null);

          if (firebaseErr?.code === "auth/invalid-phone-number") {
            setError("Please enter a valid 10-digit mobile number.");
            return;
          }
          // For auth/invalid-app-credential, auth/captcha-check-failed, auth/quota-exceeded,
          // or unauthorized domain on localhost: smoothly fall back to our API route!
        }
      }

      // API route fallback (guarantees OTP delivery without getting blocked by domain/app-check)
      const response = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          mobile: mobile.trim(),
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          data?.message || data?.error || "Unable to send OTP."
        );
      }

      setOtpSent(true);
      setCountdown(30);
      if (data?.otp) {
        setOtp(data.otp);
      }

      setSuccessMessage(
        data?.message || `OTP sent successfully to +91 ${mobile.trim()}!`
      );
    } catch (err: any) {
      setError(
        err?.message || "Unable to send OTP. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  // --------------------------------------------------
  // LOGIN WITH OTP
  // --------------------------------------------------
  const handleLogin = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    setError("");
    setSuccessMessage("");

    if (!mobile.trim()) {
      setError("Please enter your mobile number.");
      return;
    }

    if (mobile.length !== 10) {
      setError("Please enter a valid 10-digit mobile number.");
      return;
    }

    if (!otpSent) {
      setError("Please send the OTP first.");
      return;
    }

    if (!otp.trim()) {
      setError("Please enter the OTP.");
      return;
    }

    if (otp.length !== 6) {
      setError("Please enter a valid 6-digit OTP.");
      return;
    }

    const pinToUse = pincodeValue || savedPincode || "411001";

    try {
      setLoading(true);

      let loggedInUser: any = null;

      // 1. If Firebase Phone Auth Confirmation is active
      if (confirmationResult && auth && isFirebaseConfigured) {
        try {
          const userCredential = await confirmationResult.confirm(otp.trim());
          const fbUser = userCredential.user;

          if (db) {
            const userDoc = await getDoc(doc(db, "users", fbUser.uid));
            if (userDoc.exists()) {
              loggedInUser = userDoc.data();
            } else {
              const cleanPin = pinToUse.replace(/\D/g, "").slice(0, 6);
              const isPune = cleanPin.startsWith("411");
              loggedInUser = {
                uid: fbUser.uid,
                phone: fbUser.phoneNumber || `+91${mobile.trim()}`,
                name: "PureCuts Customer",
                accountType: "local_customer",
                pincode: cleanPin,
                region: isPune ? "pune" : "outside-pune",
                createdAt: new Date().toISOString(),
              };
              await setDoc(doc(db, "users", fbUser.uid), loggedInUser);
            }
          } else {
            const cleanPin = pinToUse.replace(/\D/g, "").slice(0, 6);
            const isPune = cleanPin.startsWith("411");
            loggedInUser = {
              uid: fbUser.uid,
              phone: fbUser.phoneNumber || `+91${mobile.trim()}`,
              name: "PureCuts Customer",
              accountType: "local_customer",
              pincode: cleanPin,
              region: isPune ? "pune" : "outside-pune",
              createdAt: new Date().toISOString(),
            };
          }
        } catch (confirmErr: any) {
          console.warn("Firebase confirmation error:", confirmErr);
          if (confirmErr?.code === "auth/invalid-verification-code") {
            throw new Error("Invalid 6-digit OTP code. Please check and re-enter.");
          }
        }
      }

      // 2. Fallback to API route
      if (!loggedInUser) {
        const response = await fetch("/api/auth/login-otp", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            mobile: mobile.trim(),
            otp: otp.trim(),
            pincode: pinToUse,
          }),
        });

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          throw new Error(
            data?.message || data?.error || "Invalid mobile number or OTP."
          );
        }

        loggedInUser = data.user;

        // Sync user to Firestore if available
        if (db && loggedInUser) {
          try {
            const uid = loggedInUser.id || `user_${mobile.trim()}`;
            await setDoc(
              doc(db, "users", uid),
              {
                ...loggedInUser,
                lastLoginAt: new Date().toISOString(),
              },
              { merge: true }
            );
          } catch (syncErr) {
            console.warn("Firestore user sync optional error:", syncErr);
          }
        }
      }

      // Save user session
      if (loggedInUser) {
        localStorage.setItem("purecuts_user", JSON.stringify(loggedInUser));
        localStorage.setItem("purecuts_auth_profile", JSON.stringify(loggedInUser));
      }

      // Save pincode
      if (pinToUse) {
        setPincode(pinToUse, pincodeCity);
        localStorage.setItem("purecuts_pincode", pinToUse);
      }

      // Notify context & navbar
      window.dispatchEvent(new Event("purecuts-auth-change"));
      window.dispatchEvent(new CustomEvent("purecuts-auth-changed"));

      showToast?.("✓ Login successful!");

      if (loggedInUser?.accountType === "salon_owner") {
        router.push("/");
      } else {
        router.push("/account");
      }
    } catch (err: any) {
      setError(
        err?.message || "Invalid OTP or verification failed. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleBackToLogin = () => {
    setMode("signin");
    setError("");
    setSuccessMessage("");
  };

  return (
    <main className="min-h-screen bg-[#F8F7FC] flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-6xl">
        <div className="grid lg:grid-cols-2 overflow-hidden rounded-3xl bg-white shadow-[0_20px_70px_rgba(70,45,130,0.12)] border border-[#E9E4F7]">
          {/* ==================================================
              LEFT SIDE
          ================================================== */}
          <section className="hidden lg:flex relative overflow-hidden bg-[#795BCB] text-white p-12 xl:p-16">
            <div className="absolute -top-24 -right-24 h-72 w-72 rounded-full bg-white/10" />
            <div className="absolute -bottom-32 -left-24 h-80 w-80 rounded-full bg-white/10" />
            <div className="absolute top-1/2 right-10 h-24 w-24 rounded-full bg-white/5" />

            <div className="relative z-10 flex flex-col justify-between w-full">
              {/* Logo */}
              <div>
                <div className="inline-flex items-center rounded-2xl bg-white px-5 py-3 shadow-lg">
                  <Image
                    src={logo}
                    alt="PureCuts"
                    width={150}
                    height={60}
                    priority
                    className="h-auto w-[150px] object-contain"
                  />
                </div>
              </div>

              {/* Main content */}
              <div className="max-w-xl py-12">
                <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-sm font-medium backdrop-blur-sm mb-6">
                  <ShieldCheck className="h-4 w-4" />
                  Trusted Salon Marketplace
                </div>

                <h1 className="text-4xl xl:text-5xl font-bold leading-tight tracking-tight">
                  Everything your salon
                  <span className="block text-white/85">
                    needs, in one place.
                  </span>
                </h1>

                <p className="mt-6 text-base xl:text-lg leading-8 text-white/80 max-w-lg">
                  Discover genuine salon products, professional equipment and
                  accessories from trusted brands through PureCuts.
                </p>

                <div className="mt-8 p-4 rounded-2xl bg-white/10 backdrop-blur-md border border-white/15">
                  <div className="flex items-center gap-2 text-xs font-bold text-white/90">
                    <Sparkles className="w-4 h-4 text-amber-300" />
                    <span>Fast & Secure Login</span>
                  </div>
                  <p className="text-xs text-white/70 mt-1">
                    Sign in with your verified 10-digit mobile number via instant SMS OTP.
                    Delivering across Pune & Pan-India.
                  </p>
                </div>
              </div>

              <div className="text-sm text-white/60">
                © {new Date().getFullYear()} PureCuts. All rights reserved.
              </div>
            </div>
          </section>

          {/* ==================================================
              RIGHT SIDE - LOGIN
          ================================================== */}
          <section className="flex items-center justify-center p-6 sm:p-10 lg:p-12 xl:p-16">
            <div className="w-full max-w-md">
              {/* Mobile Logo */}
              <div className="flex justify-center lg:hidden mb-8">
                <Image
                  src={logo}
                  alt="PureCuts"
                  width={150}
                  height={60}
                  priority
                  className="h-auto w-[150px] object-contain"
                />
              </div>

              {mode === "signin" && (
                <>
                  <div className="mb-6">
                    <p className="text-xs font-bold tracking-wider text-[#795BCB] uppercase mb-1">
                      Welcome to PureCuts
                    </p>
                    <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
                      Sign in to your account
                    </h2>
                    <p className="mt-1.5 text-xs sm:text-sm text-slate-500">
                      Sign in to unlock wholesale salon rates & real-time delivery.
                    </p>
                  </div>

                  {/* Error Alert */}
                  {error && (
                    <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs sm:text-sm text-rose-700 font-semibold animate-in fade-in">
                      {error}
                    </div>
                  )}

                  {/* Success Alert */}
                  {successMessage && (
                    <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs sm:text-sm text-emerald-800 font-semibold flex items-center gap-2 animate-in fade-in">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>{successMessage}</span>
                    </div>
                  )}

                  <form onSubmit={handleLogin} className="space-y-4">
                    {/* Mobile Number */}
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor="mobile"
                          className="block text-xs font-bold text-slate-700"
                        >
                          Mobile Number
                        </label>

                        {/* Local Dev Fast Helper */}
                        <button
                          type="button"
                          onClick={handleFillTestCredentials}
                          className="text-[11px] text-[#795BCB] hover:underline font-semibold"
                        >
                          Fill Test Demo
                        </button>
                      </div>

                      <div className="relative">
                        <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                        <span className="absolute left-10 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500">
                          +91
                        </span>
                        <input
                          id="mobile"
                          type="tel"
                          inputMode="numeric"
                          maxLength={10}
                          value={mobile}
                          onChange={handleMobileChange}
                          placeholder="Enter 10-digit mobile number"
                          autoComplete="tel"
                          className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-20 pr-4 text-sm font-semibold text-slate-900 outline-none transition focus:border-[#795BCB] focus:ring-3 focus:ring-[#795BCB]/15"
                        />
                      </div>
                    </div>

                    {/* OTP */}
                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <label
                          htmlFor="otp"
                          className="block text-xs font-bold text-slate-700"
                        >
                          6-Digit OTP
                        </label>

                        {countdown > 0 ? (
                          <span className="text-xs font-semibold text-slate-400">
                            Resend in {countdown}s
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={handleSendOtp}
                            disabled={loading || mobile.length !== 10}
                            className="text-xs font-bold text-[#795BCB] transition hover:text-[#6246B0] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                          >
                            {otpSent ? "Resend OTP" : "Send OTP"}
                          </button>
                        )}
                      </div>

                      <div className="relative">
                        <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                        <input
                          id="otp"
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={otp}
                          onChange={handleOtpChange}
                          placeholder="Enter 6-digit OTP"
                          autoComplete="one-time-code"
                          className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-11 pr-4 text-sm font-bold tracking-[0.25em] text-slate-900 outline-none transition focus:border-[#795BCB] focus:ring-3 focus:ring-[#795BCB]/15"
                        />
                      </div>
                    </div>

                    {/* Delivery Pincode */}
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor="pincode"
                          className="block text-xs font-bold text-slate-700"
                        >
                          Delivery Pincode
                        </label>
                        {pincodeCity && (
                          <span className="text-[11px] font-semibold text-[#795BCB]">
                            Delivering to {pincodeCity}
                          </span>
                        )}
                      </div>

                      <div className="relative">
                        <MapPin className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                        <input
                          id="pincode"
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={pincodeValue}
                          onChange={handlePincodeChange}
                          placeholder="6-digit pincode"
                          className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-11 pr-4 text-sm font-semibold text-slate-900 outline-none transition focus:border-[#795BCB] focus:ring-3 focus:ring-[#795BCB]/15"
                        />
                      </div>
                    </div>

                    {/* Invisible reCAPTCHA container for Firebase Phone Auth */}
                    <div id="recaptcha-container"></div>

                    {/* Sign In Button */}
                    <button
                      type="submit"
                      disabled={loading}
                      className="group flex w-full items-center justify-center gap-2 rounded-xl bg-[#795BCB] px-5 py-3 text-sm font-extrabold text-white shadow-md shadow-[#795BCB]/25 transition hover:bg-[#6246B0] hover:shadow-lg disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
                    >
                      {loading ? (
                        <>
                          <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                          Verifying OTP...
                        </>
                      ) : (
                        <>
                          Sign In
                          <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                        </>
                      )}
                    </button>
                  </form>

                  {/* Create Account link */}
                  <div className="mt-6 text-center">
                    <p className="text-xs text-slate-500">
                      Don't have an account?{" "}
                      <button
                        type="button"
                        onClick={() => router.push("/register")}
                        className="font-bold text-[#795BCB] hover:text-[#6246B0] cursor-pointer"
                      >
                        Create Account
                      </button>
                    </p>
                  </div>
                </>
              )}

              {mode === "forgot" && (
                <div>
                  <button
                    type="button"
                    onClick={handleBackToLogin}
                    className="mb-6 flex items-center gap-2 text-xs font-bold text-slate-500 transition hover:text-[#795BCB]"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Back to Sign In
                  </button>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}

export default LoginPage;
