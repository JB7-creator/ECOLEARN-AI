import { useState, type ChangeEvent } from "react";
import { Camera, Recycle, Upload } from "lucide-react";
import { EmptyDataState, StatusPill } from "../components/ui";

const DISPOSAL_RULES = [
  { key: "plastic", label: "Plastic", bin: "Blue bin", note: "Rinse and flatten clean PET bottles.", recyclable: true },
  { key: "paper", label: "Paper", bin: "Green bin", note: "Dry, unstained office/notebook paper.", recyclable: true },
  { key: "cardboard", label: "Cardboard", bin: "Green bin", note: "Flatten dry boxes before drop-off.", recyclable: true },
  { key: "metal", label: "Metal", bin: "Yellow bin", note: "Empty cans and clean tins.", recyclable: true },
  { key: "glass", label: "Glass", bin: "Clear bin", note: "Wrap broken glass separately for staff.", recyclable: true },
  { key: "e_waste", label: "E-waste", bin: "IT / Facilities drop-off", note: "Never place batteries or cables in general bins.", recyclable: true },
  { key: "general_waste", label: "General waste", bin: "Black bin", note: "Contaminated residual wrappers and tissues.", recyclable: false },
];

export function WasteModule() {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);

  const handleFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setPreviewUrl(URL.createObjectURL(file));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2B624A] pb-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">
            Waste classification and recovery
          </h2>
          <p className="mt-1 text-sm text-[#B7CBC0]">
            Advisory sorting is strictly separated from evidence-backed staff recovery logs.
          </p>
        </div>
        <StatusPill tone="burnt" label="CV weights unavailable (503 honest mode)" />
      </div>

      <figure className="relative isolate overflow-hidden rounded-[8px] border border-[#2B624A] bg-[#143628]">
        <img
          src="/images/waste-recovery.jpg"
          alt=""
          aria-hidden="true"
          className="h-36 w-full object-cover sm:h-44"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#0C241B]/90 via-[#0C241B]/55 to-transparent" />
        <figcaption className="absolute inset-y-0 left-0 flex max-w-xl flex-col justify-center px-5 py-4 sm:px-7">
          <span className="text-xs font-semibold text-[#F6B384]">Campus waste workflow</span>
          <span className="mt-1 font-display text-lg font-bold text-white sm:text-xl">Sort carefully. Verify recovery separately.</span>
          <span className="mt-1.5 text-xs text-[#D3E1D8]">Illustrative photo only; confirm actual MNUC bin labels before operational use.</span>
        </figcaption>
      </figure>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        <section className="rounded-[8px] border border-[#E5884A] bg-gradient-to-br from-[#B84E10] to-[#9E3F0B] p-5 lg:col-span-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Camera className="h-4 w-4 text-[#FFE3D1]" />
            <span>Capture or upload item photo</span>
          </div>
          <p className="mt-1.5 text-xs text-[#FFE3D1]">
            Works on mobile HTTP LAN via native camera capture and strips EXIF/GPS metadata server-side.
          </p>

          <div className="mt-4 overflow-hidden rounded-[8px] border border-dashed border-white/35 bg-[#0C241B] p-4">
            {previewUrl ? (
              <div className="space-y-3">
                <img
                  src={previewUrl}
                  alt="Selected waste item preview"
                  className="max-h-60 w-full rounded-[6px] object-cover"
                />
                <p className="text-xs text-[#B7CBC0]">Selected: {fileName}</p>
                <div className="rounded-[5px] border border-[#E87A33] bg-[#29170E] px-3 py-2 text-xs text-[#EADBD0]">
                  Classifier endpoint returns HTTP 503 until trained MobileNetV3-Small weights are
                  placed at{" "}
                  <code className="font-semibold text-[#F6B384]">
                    ml/waste/mobilenetv3_waste.pt
                  </code>
                  .
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center py-8 text-center">
                <Upload className="h-7 w-7 text-[#E87A33]" />
                <p className="mt-2 text-sm font-medium text-white">No image selected</p>
                <p className="mt-1 text-xs text-[#B7CBC0]">JPEG, PNG, or WEBP up to 5 MB</p>
              </div>
            )}
          </div>

          <label className="mt-4 flex w-full cursor-pointer items-center justify-center gap-2 rounded-[6px] border border-[#2B624A] bg-[#0C241B] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1B4332]">
            <Camera className="h-4 w-4 text-[#E87A33]" />
            <span>Take photo or browse</span>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFile}
              className="sr-only"
            />
          </label>
        </section>

        <section className="space-y-4 lg:col-span-7">
          <div className="overflow-hidden rounded-[8px] border border-[#2B624A] bg-[#143628]">
            <div className="flex items-center justify-between border-b border-[#2B624A] px-4 py-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Recycle className="h-4 w-4 text-[#E87A33]" />
                <span>Campus disposal rules (configurable)</span>
              </div>
              <span className="text-xs text-[#B7CBC0]">7 categories</span>
            </div>
            <div className="divide-y divide-[#2B624A]/75">
              {DISPOSAL_RULES.map((r) => (
                <div
                  key={r.key}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                >
                  <div>
                    <span className="font-semibold text-white">{r.label}</span>
                    <p className="text-xs text-[#B7CBC0]">{r.note}</p>
                  </div>
                  <StatusPill tone={r.recyclable ? "forest" : "coffee"} label={r.bin} />
                </div>
              ))}
            </div>
          </div>

          <EmptyDataState
            title="Verified recovery records require evidence"
            description="No bulk weight recovery records exist yet. Items classified as recyclable are never counted as recovered until waste staff upload a receipt or proof photo."
          />
        </section>
      </div>
    </div>
  );
}
