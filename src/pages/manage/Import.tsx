import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useMyAdminStudio } from "@/hooks/useAttribution";
import { useState, useCallback } from "react";
import { ManageLayout } from "@/components/manage/ManageLayout";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Upload,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  ChevronRight,
  Loader2,
  X,
  Columns,
  Users,
  Calendar,
  CreditCard,
  Info,
  Sparkles,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { api, isBackendConfigured } from "@/lib/backend";
import type { ImportSource } from "@/types/database";
import {
  CONNECTOR_PROVIDERS,
  CONNECTOR_LEGAL_NOTICE,
  CONNECTOR_SHORT_DISCLAIMER,
  detectProviderFormat,
  getProviderDisplayName,
  parseCsvFile,
  autoMatchColumns,
  validateClientRows,
  type ConnectorProviderInfo,
  type ParsedCsv,
  type ColumnMatch,
  type TargetField,
  type RowError,
} from "@/lib/connectors";

type ImportStep = "source" | "upload" | "mapping" | "preview" | "processing" | "complete";

type ColumnMapping = ColumnMatch;

// Build source options from connector providers
const sourceOptions = Object.entries(CONNECTOR_PROVIDERS).map(([id, info]) => ({
  value: id as ImportSource,
  label: info.name,
  description: info.description,
  disclaimer: info.disclaimer,
  trademark: info.trademark,
  exportInstructions: info.exportInstructions,
}));

const importTypes = [
  { value: "clients", label: "Clients / Students", icon: Users, description: "Names, emails, phone numbers, emergency contacts" },
];

// Target fields for a client/student import, with header aliases used for
// auto-matching against real-world Mindbody/Momence/Arketa export columns.
const CLIENT_TARGETS: TargetField[] = [
  { value: "first_name", label: "First Name", required: true, aliases: ["FirstName", "given name", "first"] },
  { value: "last_name", label: "Last Name", required: true, aliases: ["LastName", "surname", "last"] },
  { value: "email", label: "Email", required: true, aliases: ["email address", "e-mail"] },
  { value: "phone", label: "Phone", aliases: ["Mobile Phone", "cell", "mobile", "phone number"] },
  { value: "date_of_birth", label: "Date of Birth", aliases: ["Birth Date", "dob", "birthday"] },
  { value: "emergency_contact_name", label: "Emergency Contact Name", aliases: ["emergency name"] },
  { value: "emergency_contact_phone", label: "Emergency Contact Phone", aliases: ["emergency phone"] },
  { value: "notes", label: "Notes", aliases: ["note", "comments"] },
  { value: "tags", label: "Tags", aliases: ["tag", "labels"] },
  { value: "pronouns", label: "Pronouns" },
];

const targetFieldOptions = [
  { value: "__skip__", label: "Skip this column" },
  ...CLIENT_TARGETS.map((t) => ({ value: t.value, label: t.label })),
];

export default function ImportManage() {
  const { isDemoMode } = useAuth();
  const live = !isDemoMode;
  const { data: studio } = useMyAdminStudio();
  const [step, setStep] = useState<ImportStep>("source");
  // ?source=mindbody (from the setup wizard) preselects a platform this tool reads; anything else is ignored.
  const [searchParams] = useSearchParams();
  const [selectedSource, setSelectedSource] = useState<ImportSource | "">(() => {
    const wanted = searchParams.get("source");
    return sourceOptions.find((o) => o.value === wanted)?.value ?? "";
  });
  const [selectedImportType, setSelectedImportType] = useState("");
  const [fileName, setFileName] = useState("");
  const [fileSize, setFileSize] = useState(0);
  const [columnMappings, setColumnMappings] = useState<ColumnMapping[]>([]);
  const [parsed, setParsed] = useState<ParsedCsv | null>(null);
  const [rowErrors, setRowErrors] = useState<RowError[]>([]);
  const [progress, setProgress] = useState(0);
  const [importResults, setImportResults] = useState({ total: 0, success: 0, errors: 0, skipped: 0 });
  const { toast } = useToast();

  const handleFileUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.name.endsWith(".csv")) {
      toast({ title: "Invalid file", description: "Please upload a CSV file.", variant: "destructive" });
      return;
    }

    setFileName(file.name);
    setFileSize(file.size);

    try {
      const result = await parseCsvFile(file);
      if (result.headers.length === 0 || result.rows.length === 0) {
        toast({ title: "Empty file", description: "That CSV has no data rows.", variant: "destructive" });
        return;
      }

      // Surface the detected provider (purely informational).
      const detected = detectProviderFormat(result.headers);
      if (detected && detected.providerId !== selectedSource) {
        toast({
          title: "Format detected",
          description: `Looks like a ${getProviderDisplayName(detected.providerId)} export.`,
        });
      }

      setParsed(result);
      setColumnMappings(autoMatchColumns(result.headers, result.rows, CLIENT_TARGETS));
      setStep("mapping");
    } catch (err) {
      toast({
        title: "Could not read file",
        description: err instanceof Error ? err.message : "Unknown error parsing CSV.",
        variant: "destructive",
      });
    }
  }, [toast, selectedSource]);

  const handleMappingChange = (index: number, targetField: string) => {
    setColumnMappings((prev) =>
      prev.map((m, i) => (i === index ? { ...m, targetField, autoMatched: false } : m))
    );
  };

  const handleStartImport = async () => {
    if (live && (!isBackendConfigured() || !studio)) {
      toast({ title: "Import unavailable", description: "Load your studio before importing members.", variant: "destructive" });
      return;
    }
    setStep("processing");
    setProgress(0);

    // Validate, dedupe, and map the real parsed rows.
    const result = validateClientRows(parsed?.rows ?? [], columnMappings);

    let finalErrors = result.errors;
    let success = result.valid;
    let skipped = result.duplicates;

    // When a backend is configured, persist the validated records server-side;
    // otherwise this is a local validation/dry-run (demo).
    if (live && result.records.length > 0) {
      try {
        const { data, error } = await api.invoke<{
          total: number;
          success: number;
          skipped: number;
          errors: { row: number; message: string }[];
        }>("import-members", {
          studioId: studio!.studio_id,
          source: selectedSource,
          fileName,
          records: result.records,
        });
        if (error) throw new Error(error.message);
        if (!data || !Number.isInteger(data.success) || data.success < 0 || !Number.isInteger(data.skipped) || data.skipped < 0 || !Array.isArray(data.errors)) {
          throw new Error("The server did not confirm the import. Please try again.");
        }
        const serverErrors = data?.errors ?? [];
        finalErrors = [...result.errors, ...serverErrors];
        success = data?.success ?? 0;
        skipped = result.duplicates + (data?.skipped ?? 0);
      } catch (err) {
        toast({
          title: "Import failed",
          description: err instanceof Error ? err.message : "Could not reach the import service.",
          variant: "destructive",
        });
        setStep("preview");
        return;
      }
    }

    setRowErrors(finalErrors);

    setProgress(100);
    setImportResults({ total: parsed?.rows.length ?? result.total, success, errors: finalErrors.length, skipped });
    setStep("complete");
  };

  const handleReset = () => {
    setStep("source");
    setSelectedSource("");
    setSelectedImportType("");
    setFileName("");
    setFileSize(0);
    setColumnMappings([]);
    setParsed(null);
    setRowErrors([]);
    setProgress(0);
  };

  return (
    <ManageLayout>
      <div className="space-y-6 max-w-3xl">
        {/* Header */}
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Import Data</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Import members from another platform or a CSV export
          </p>
        </div>

        {/* Progress Steps */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {[
            { key: "source", label: "Source" },
            { key: "upload", label: "Upload" },
            { key: "mapping", label: "Map Columns" },
            { key: "preview", label: "Preview" },
            { key: "processing", label: "Import" },
            { key: "complete", label: "Done" },
          ].map((s, i, arr) => {
            const steps: ImportStep[] = ["source", "upload", "mapping", "preview", "processing", "complete"];
            const currentIndex = steps.indexOf(step);
            const stepIndex = steps.indexOf(s.key as ImportStep);
            const isDone = stepIndex < currentIndex;
            const isCurrent = s.key === step;

            return (
              <div key={s.key} className="flex items-center gap-2">
                <div
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full transition-colors ${
                    isCurrent ? "bg-primary text-primary-foreground" :
                    isDone ? "bg-accent-sage/20 text-accent-sage" :
                    "bg-secondary text-muted-foreground"
                  }`}
                >
                  {isDone && <CheckCircle2 className="h-3 w-3" />}
                  <span>{s.label}</span>
                </div>
                {i < arr.length - 1 && <ChevronRight className="h-3 w-3 text-muted-foreground" />}
              </div>
            );
          })}
        </div>

        {/* Step: Source Selection */}
        {step === "source" && (
          <div className="space-y-6">
            {/* Legal Notice Banner */}
            <Card className="border-amber-200 bg-amber-50/50">
              <CardContent className="py-4">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                  <div className="text-sm text-amber-800 space-y-2">
                    <p className="font-semibold">Data Import Disclaimer</p>
                    <p className="text-xs leading-relaxed whitespace-pre-line">{CONNECTOR_LEGAL_NOTICE}</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Select Source Platform</CardTitle>
                <CardDescription>Where is your data coming from? Tandava is not affiliated with any of these providers.</CardDescription>
              </CardHeader>
              <CardContent className="grid sm:grid-cols-2 gap-3">
                {sourceOptions.map((source) => (
                  <button
                    key={source.value}
                    onClick={() => setSelectedSource(source.value)}
                    className={`p-4 rounded-xl border text-start transition-all ${
                      selectedSource === source.value
                        ? "border-primary bg-primary/5"
                        : "border-border hover:border-primary/30"
                    }`}
                  >
                    <p className="text-sm font-semibold">{source.label}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{source.description}</p>
                    {source.value !== "generic_csv" && (
                      <p className="text-[10px] text-muted-foreground/70 mt-2 italic">
                        Not affiliated with this provider
                      </p>
                    )}
                  </button>
                ))}
              </CardContent>
            </Card>

            {selectedSource && (
              <Card>
                <CardHeader>
                  <CardTitle>What are you importing?</CardTitle>
                  <CardDescription>Select the type of data to import</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {importTypes.map((type) => (
                    <button
                      key={type.value}
                      onClick={() => setSelectedImportType(type.value)}
                      className={`flex items-center gap-3 w-full p-4 rounded-xl border text-start transition-all ${
                        selectedImportType === type.value
                          ? "border-primary bg-primary/5"
                          : "border-border hover:border-primary/30"
                      }`}
                    >
                      <div className="h-10 w-10 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                        <type.icon className="h-5 w-5 text-primary" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold">{type.label}</p>
                        <p className="text-xs text-muted-foreground">{type.description}</p>
                      </div>
                    </button>
                  ))}
                </CardContent>
              </Card>
            )}

            {selectedSource && selectedImportType && (
              <div className="flex justify-end">
                <Button onClick={() => setStep("upload")}>
                  Continue <ArrowRight className="h-4 w-4 ms-2" />
                </Button>
              </div>
            )}
          </div>
        )}

        {/* Step: File Upload */}
        {step === "upload" && (
          <div className="space-y-6">
            {/* Export Instructions */}
            {selectedSource && selectedSource !== "generic_csv" && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base flex items-center gap-2">
                    <Info className="h-4 w-4 text-muted-foreground" />
                    How to export from {sourceOptions.find(s => s.value === selectedSource)?.label.replace(' Import', '')}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="text-sm text-muted-foreground whitespace-pre-line leading-relaxed">
                    {sourceOptions.find(s => s.value === selectedSource)?.exportInstructions}
                  </div>
                  <p className="text-[10px] text-muted-foreground/70 mt-4 italic">
                    {sourceOptions.find(s => s.value === selectedSource)?.disclaimer}
                  </p>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader>
                <CardTitle>Upload CSV File</CardTitle>
                <CardDescription>
                  {selectedSource === "generic_csv"
                    ? "Upload any CSV file with your studio data"
                    : "Upload the CSV file you exported from your previous platform"
                  }
                </CardDescription>
              </CardHeader>
              <CardContent>
                <label className="block border-2 border-dashed border-border rounded-xl p-12 text-center cursor-pointer hover:border-primary/30 transition-colors">
                  <Upload className="h-10 w-10 text-muted-foreground mx-auto" />
                  <p className="text-sm font-medium mt-3">Drop your CSV file here or click to browse</p>
                  <p className="text-xs text-muted-foreground mt-1">Maximum file size: 50MB</p>
                  <input
                    type="file"
                    accept=".csv"
                    className="hidden"
                    onChange={handleFileUpload}
                  />
                </label>

                <div className="flex justify-between mt-4">
                  <Button variant="outline" onClick={() => setStep("source")}>
                    Back
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Step: Column Mapping */}
        {step === "mapping" && (
          <div className="space-y-6">
            {/* Auto-detection banner */}
            {selectedSource && selectedSource !== "generic_csv" && (
              <div className="flex items-center gap-2 px-4 py-3 bg-blue-50 border border-blue-200 rounded-xl text-sm">
                <Sparkles className="h-4 w-4 text-blue-500" />
                <span className="text-blue-800">
                  Auto-detected format: <strong>{getProviderDisplayName(selectedSource)}</strong>. Columns are mapped for you.
                </span>
              </div>
            )}

            <Card>
              <CardHeader>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle>Map Columns</CardTitle>
                    <CardDescription>
                      We auto-detected {columnMappings.filter((m) => m.autoMatched).length} of {columnMappings.length} columns. Review and adjust mappings below.
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    <FileSpreadsheet className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm text-muted-foreground">{fileName}</span>
                    <span className="text-xs text-muted-foreground">({(fileSize / 1024).toFixed(0)} KB)</span>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {/* Header */}
                  <div className="hidden sm:grid sm:grid-cols-[1fr,auto,1fr,1fr] gap-3 px-3 py-2 text-xs font-medium text-muted-foreground uppercase tracking-wider">
                    <span>CSV Column</span>
                    <span></span>
                    <span>Maps To</span>
                    <span>Sample Values</span>
                  </div>

                  {columnMappings.map((mapping, index) => (
                    <div
                      key={index}
                      className={`grid grid-cols-1 sm:grid-cols-[1fr,auto,1fr,1fr] gap-3 items-center p-3 rounded-xl ${
                        mapping.targetField ? "bg-secondary/30" : "bg-secondary/10"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <Columns className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        <span className="text-sm font-medium truncate">{mapping.sourceColumn}</span>
                        {mapping.isRequired && (
                          <Badge variant="outline" className="text-[9px] px-1 shrink-0">Required</Badge>
                        )}
                      </div>

                      <ArrowRight className="hidden sm:block h-3 w-3 text-muted-foreground" />

                      <Select
                        value={mapping.targetField || "__skip__"}
                        onValueChange={(val) => handleMappingChange(index, val === "__skip__" ? "" : val)}
                      >
                        <SelectTrigger aria-label={`Map ${mapping.sourceColumn}`} className="h-11 text-sm">
                          <SelectValue placeholder="Skip" />
                        </SelectTrigger>
                        <SelectContent>
                          {targetFieldOptions.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>

                      <div className="text-xs text-muted-foreground truncate">
                        <span className="sm:hidden">Sample: </span>{mapping.sampleValues.filter(Boolean).slice(0, 2).join(", ")}
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <div className="flex justify-between">
              <Button variant="outline" onClick={() => setStep("upload")}>
                Back
              </Button>
              <Button onClick={() => setStep("preview")}>
                Preview Import <ArrowRight className="h-4 w-4 ms-2" />
              </Button>
            </div>
          </div>
        )}

        {/* Step: Preview */}
        {step === "preview" && (
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Import Preview</CardTitle>
                <CardDescription>Review what will be imported before confirming</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="p-4 rounded-xl bg-secondary/50 text-center">
                    <p className="text-2xl font-bold">{(parsed?.rows.length ?? 0).toLocaleString()}</p>
                    <p className="text-xs text-muted-foreground">Total Records</p>
                  </div>
                  <div className="p-4 rounded-xl bg-secondary/50 text-center">
                    <p className="text-2xl font-bold">{columnMappings.filter((m) => m.targetField).length}</p>
                    <p className="text-xs text-muted-foreground">Mapped Fields</p>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-accent-sage/10 border border-accent-sage/20">
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="h-4 w-4 text-accent-sage mt-0.5" />
                    <div>
                      <p className="text-sm font-medium">Ready to import</p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {(parsed?.rows.length ?? 0).toLocaleString()} {selectedImportType} records from {sourceOptions.find(s => s.value === selectedSource)?.label} will be validated and imported.
                        Duplicates (matched by email) will be skipped.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Sample Preview Table — real first 3 rows of the uploaded file */}
                <div>
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">First 3 rows</p>
                  <div className="overflow-x-auto rounded-xl border border-border">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border">
                          {columnMappings.filter((m) => m.targetField).slice(0, 4).map((m) => (
                            <th key={m.sourceColumn} className="text-start p-2 text-xs font-medium text-muted-foreground">
                              {m.targetField.replace(/_/g, " ")}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {(parsed?.rows ?? []).slice(0, 3).map((row, rowIdx) => (
                          <tr key={rowIdx} className="border-b border-border last:border-0">
                            {columnMappings.filter((m) => m.targetField).slice(0, 4).map((m) => (
                              <td key={m.sourceColumn} className="p-2 text-xs">
                                {row[m.sourceColumn] || <span className="text-muted-foreground">—</span>}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </CardContent>
            </Card>

            <div className="flex justify-between">
              <Button variant="outline" onClick={() => setStep("mapping")}>
                Back
              </Button>
              <Button onClick={handleStartImport} disabled={live && !studio}>
                Start Import <ArrowRight className="h-4 w-4 ms-2" />
              </Button>
            </div>
          </div>
        )}

        {/* Step: Processing */}
        {step === "processing" && (
          <Card>
            <CardContent className="py-16 text-center space-y-6">
              <Loader2 className="h-12 w-12 text-primary mx-auto animate-spin" />
              <div>
                <h3 className="text-lg font-semibold">Importing your data...</h3>
                <p className="text-sm text-muted-foreground mt-1">This may take a moment</p>
              </div>
              <div className="max-w-sm mx-auto space-y-2">
                <Progress value={progress} className="h-2" />
                <p className="text-xs text-muted-foreground">{progress}% complete</p>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Step: Complete */}
        {step === "complete" && (
          <div className="space-y-6">
            <Card>
              <CardContent className="py-12 text-center space-y-4">
                <CheckCircle2 className="h-16 w-16 text-accent-sage mx-auto" />
                <div>
                  <h3 className="text-xl font-semibold">{live ? "Import results" : "Validation results"}</h3>
                  <p className="text-sm text-muted-foreground mt-1">{live ? `${importResults.success} member records imported.` : "Demo validation only. No member records were saved."}</p>
                </div>

                <div className="grid grid-cols-4 gap-4 max-w-md mx-auto pt-4">
                  <div className="text-center">
                    <p className="text-2xl font-bold">{importResults.total}</p>
                    <p className="text-xs text-muted-foreground">Total</p>
                  </div>
                  <div className="text-center">
                    <p className="text-2xl font-bold text-accent-sage">{importResults.success}</p>
                    <p className="text-xs text-muted-foreground">{live ? "Imported" : "Valid"}</p>
                  </div>
                  <div className="text-center">
                    <p className="text-2xl font-bold text-destructive">{importResults.errors}</p>
                    <p className="text-xs text-muted-foreground">Errors</p>
                  </div>
                  <div className="text-center">
                    <p className="text-2xl font-bold text-accent-gold">{importResults.skipped}</p>
                    <p className="text-xs text-muted-foreground">Skipped</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {importResults.errors > 0 && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 text-destructive" />
                    {importResults.errors} Import Errors
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {rowErrors.slice(0, 20).map((error, i) => (
                    <div key={i} className="flex items-start gap-2 p-2 rounded-lg bg-destructive/5 text-sm">
                      <AlertCircle className="h-3.5 w-3.5 text-destructive mt-0.5 shrink-0" />
                      <span>Row {error.row}: {error.message}</span>
                    </div>
                  ))}
                  {rowErrors.length > 20 && (
                    <p className="text-xs text-muted-foreground">+ {rowErrors.length - 20} more…</p>
                  )}
                </CardContent>
              </Card>
            )}

            <div className="flex justify-between">
              <Button variant="outline" onClick={handleReset}>
                Import More Data
              </Button>
              <Button asChild>
                <Link to="/manage">
                  Back to dashboard <ArrowRight className="h-4 w-4 ms-2" />
                </Link>
              </Button>
            </div>
          </div>
        )}

        {/* Sample history belongs only in the explicit demo. */}
        {isDemoMode && step === "source" && (
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Import History</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {[
                { date: "Jan 15, 2025", source: "CSV Migration", type: "Clients", total: 347, status: "completed" },
                { date: "Jan 15, 2025", source: "CSV Migration", type: "Attendance", total: 12430, status: "completed" },
                { date: "Jan 14, 2025", source: "CSV Migration", type: "Transactions", total: 2841, status: "partial" },
              ].map((job, i) => (
                <div key={i} className="flex items-center justify-between p-3 rounded-xl bg-secondary/30">
                  <div className="flex items-center gap-3">
                    <FileSpreadsheet className="h-4 w-4 text-muted-foreground" />
                    <div>
                      <p className="text-sm font-medium">{job.type} from {job.source}</p>
                      <p className="text-xs text-muted-foreground">{job.date} · {job.total.toLocaleString()} records</p>
                    </div>
                  </div>
                  <Badge
                    className={`text-xs ${
                      job.status === "completed" ? "bg-accent-sage/20 text-accent-sage" : "bg-accent-gold/20 text-accent-gold"
                    }`}
                  >
                    {job.status}
                  </Badge>
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </div>
    </ManageLayout>
  );
}
