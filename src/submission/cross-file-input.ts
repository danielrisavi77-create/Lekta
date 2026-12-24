/** Slaze vrijednosti iz rada, PDF-a i obrasca za provjeru podudarnosti datoteka prije predaje. */
import { analyzeCrossFileSubmission, crossFileFingerprint } from '../analysis/cross-file-submission-consistency';

export function buildCrossFileSubmissionConsistency(result: any, profile: any, core: any, pdfAudit: any, docxFile: any, pdfFile: any){
 const frontLines=(result?.preview?.paragraphs||[]).filter((paragraph: any)=>paragraph?.text&&Number(paragraph.index)<=18).map((paragraph: any)=>String(paragraph.text).trim()).filter((text: string)=>text.length>=2);
 const titleFromStructure=String(result?.documentStructure?.title||'').trim();
 const authorFromStructure=String(result?.documentStructure?.author||'').trim();
 const mentorFromFront=frontLines.find((text: string)=>/^\s*(?:mentor(?:ica)?|supervisor)\s*[:\-]?\s*.+/i.test(text))?.replace(/^\s*(?:mentor(?:ica)?|supervisor)\s*[:\-]?\s*/i,'').trim()||'';
 const front=(result?.preview?.paragraphs||[]).filter((paragraph: any)=>paragraph?.text&&Number(paragraph.index)<=18).map((paragraph: any)=>String(paragraph.text).trim()).filter((text: string)=>text.length>=8&&!/^(sadr[žz]aj|sa[žz]etak|abstract|mentor|student|ime|godina|mjesto|sveu[čc]ili[šs]te)\b/i.test(text));
 const title=titleFromStructure||front.find((text: string)=>text.split(/\s+/).length>=2&&text.length<=300);
 const year=(result?.preview?.paragraphs||[]).map((paragraph: any)=>String(paragraph?.text||'')).join(' ').match(/\b(?:19|20)\d{2}(?:[./-](?:19|20)?\d{2})?\b/)?.[0];
 const selection=profile?.selection||{};
 const docxValues: any[]=[];
 if(title)docxValues.push({field:'title',value:title,source:'docx',location:'prednji dio DOCX-a',evidence:['naslov prepoznat u prednjem dijelu dokumenta']});
 if(authorFromStructure)docxValues.push({field:'author',value:authorFromStructure,source:'docx',location:'struktura DOCX-a',evidence:['autor prepoznat u strukturi dokumenta']});
 if(core?.title)docxValues.push({field:'title',value:core.title,source:'docx-metadata',location:'docProps/core.xml, dc:title',evidence:['naslov iz DOCX metapodataka']});
 if(core?.creator)docxValues.push({field:'author',value:core.creator,source:'docx-metadata',location:'docProps/core.xml, dc:creator',evidence:['autor iz DOCX metapodataka']});
 if(mentorFromFront)docxValues.push({field:'mentor',value:mentorFromFront,source:'docx',location:'naslovnica DOCX-a',evidence:['mentor prepoznat uz oznaku Mentor']});
 if(year)docxValues.push({field:'academicYear',value:year,source:'docx',location:'prednji dio DOCX-a',evidence:['godina prepoznata u dokumentu']});
 if(selection.institution)docxValues.push({field:'institution',value:String(selection.institution),source:'form',location:'odabrani profil',evidence:['odabrana ustanova']});
 if(selection.unit)docxValues.push({field:'study',value:String(selection.unit),source:'form',location:'odabrani profil',evidence:['odabrani studij ili sastavnica']});
 if(selection.program)docxValues.push({field:'track',value:String(selection.program),source:'form',location:'odabrani profil',evidence:['odabrani smjer ili program']});
 if(selection.workType)docxValues.push({field:'workType',value:String(selection.workType),source:'form',location:'odabrani profil',evidence:['odabrana vrsta rada']});
 const files: any[]=[{name:String(docxFile?.name||result?.file?.name||'rad.docx'),type:'docx',size:Number(docxFile?.size||result?.file?.size||0),fingerprint:String(core?.fingerprint||crossFileFingerprint(String(docxFile?.name||''))),values:docxValues}];
 if(pdfFile&&pdfAudit)files.push({name:String(pdfFile.name),type:'pdf',size:Number(pdfFile.size||0),fingerprint:crossFileFingerprint(String(pdfFile.name)+':'+String(pdfFile.size||0)),values:[...(pdfAudit.title?[{field:'title',value:String(pdfAudit.title),source:'pdf-metadata',location:'PDF metapodaci, Title',evidence:['naslov iz PDF metapodataka']}]:[]),...(pdfAudit.author?[{field:'author',value:String(pdfAudit.author),source:'pdf-metadata',location:'PDF metapodaci, Author',evidence:['autor iz PDF metapodataka']}]:[])]});
 return analyzeCrossFileSubmission({files,rules:profile?.effectiveRules?.crossFileSubmissionRules||profile?.crossFileSubmissionRules});
}
