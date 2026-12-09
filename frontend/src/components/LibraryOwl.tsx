export default function LibraryOwl({
  className = "",
  portrait = true,
}: {
  className?: string;
  portrait?: boolean;
}) {
  return (
    <svg
      className={className}
      viewBox={portrait ? "0 0 80 80" : "0 0 80 90"}
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {portrait ? (
        <circle cx="40" cy="40" r="39" fill="#E5F3EA" />
      ) : (
        <>
          <ellipse
            cx="40"
            cy="84"
            rx="26"
            ry="4"
            fill="#006B5D"
            fillOpacity=".12"
          />
          <path
            d="M27 69v9m-4 1 4-2 4 2m22-10v9m-4 1 4-2 4 2"
            stroke="#D99538"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}
      <path
        d="M20 31 18 13l17 10h10l17-10-2 18c6 9 6 24-1 32H21c-7-8-7-23-1-32Z"
        fill="#006B5D"
      />
      <path
        d="M40 32c-8-13-24-7-24 5 0 14 13 20 24 26 11-6 24-12 24-26 0-12-16-18-24-5Z"
        fill="#FFF6DF"
      />
      <circle cx="29" cy="37" r="10" stroke="#233F36" strokeWidth="2" />
      <circle cx="51" cy="37" r="10" stroke="#233F36" strokeWidth="2" />
      <path
        d="M39 36h2M17 33l3 1m40 0 3-1"
        stroke="#233F36"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <ellipse cx="30" cy="38" rx="2.5" ry="3.5" fill="#233F36" />
      <ellipse cx="50" cy="38" rx="2.5" ry="3.5" fill="#233F36" />
      <circle cx="31" cy="37" r=".8" fill="white" />
      <circle cx="51" cy="37" r=".8" fill="white" />
      <path d="m36 46 4 5 4-5h-8Z" fill="#D99538" />
      <ellipse cx="22" cy="47" rx="4" ry="2" fill="#E9B19A" fillOpacity=".65" />
      <ellipse cx="58" cy="47" rx="4" ry="2" fill="#E9B19A" fillOpacity=".65" />
      <path
        d="M20 54c8-2 14-1 20 3 6-4 12-5 20-3v17c-7-2-14-1-20 2-6-3-13-4-20-2V54Z"
        fill="#FFFCF3"
        stroke="#006B5D"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M40 57v15M25 59l9 2m-9 3 9 2m12-5 9-2m-9 7 9-2"
        stroke="#99B8A5"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M16 51c-3 4-1 11 5 13l4-6-9-7Zm48 0c3 4 1 11-5 13l-4-6 9-7Z"
        fill="#008775"
      />
    </svg>
  );
}
