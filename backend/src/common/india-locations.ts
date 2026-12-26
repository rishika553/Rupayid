/**
 * 28 states and 8 Union Territories with commonly used cities and towns.
 * Copies live in frontend/src/lib and mobile/src/lib (the apps don't share runtime code);
 * keep all three identical.
 */
export type IndiaRegion = { name: string; type: 'State' | 'Union Territory'; cities: string[] };

export const INDIA_REGIONS: IndiaRegion[] = [
  { name: 'Andhra Pradesh', type: 'State', cities: ['Visakhapatnam', 'Vijayawada', 'Guntur', 'Nellore', 'Kurnool', 'Kakinada', 'Rajahmundry', 'Tirupati', 'Kadapa', 'Anantapur', 'Eluru', 'Ongole', 'Vizianagaram', 'Srikakulam', 'Machilipatnam', 'Chittoor', 'Amaravati'] },
  { name: 'Arunachal Pradesh', type: 'State', cities: ['Itanagar', 'Naharlagun', 'Pasighat', 'Tawang', 'Ziro', 'Bomdila', 'Tezu', 'Along', 'Roing', 'Namsai'] },
  { name: 'Assam', type: 'State', cities: ['Guwahati', 'Dibrugarh', 'Silchar', 'Jorhat', 'Nagaon', 'Tinsukia', 'Tezpur', 'Bongaigaon', 'Dhubri', 'Diphu', 'North Lakhimpur', 'Karimganj', 'Sivasagar', 'Goalpara', 'Barpeta'] },
  { name: 'Bihar', type: 'State', cities: ['Patna', 'Gaya', 'Bhagalpur', 'Muzaffarpur', 'Darbhanga', 'Purnia', 'Arrah', 'Begusarai', 'Katihar', 'Munger', 'Chhapra', 'Bihar Sharif', 'Sasaram', 'Hajipur', 'Dehri', 'Siwan', 'Motihari', 'Bettiah'] },
  { name: 'Chhattisgarh', type: 'State', cities: ['Raipur', 'Bhilai', 'Bilaspur', 'Korba', 'Durg', 'Rajnandgaon', 'Jagdalpur', 'Raigarh', 'Ambikapur', 'Dhamtari', 'Mahasamund', 'Chirmiri'] },
  { name: 'Goa', type: 'State', cities: ['Panaji', 'Margao', 'Vasco da Gama', 'Mapusa', 'Ponda', 'Bicholim', 'Curchorem', 'Canacona', 'Quepem', 'Valpoi'] },
  { name: 'Gujarat', type: 'State', cities: ['Ahmedabad', 'Surat', 'Vadodara', 'Rajkot', 'Bhavnagar', 'Jamnagar', 'Junagadh', 'Gandhinagar', 'Anand', 'Nadiad', 'Morbi', 'Mehsana', 'Bharuch', 'Vapi', 'Navsari', 'Porbandar', 'Bhuj', 'Gandhidham', 'Surendranagar', 'Valsad', 'Palanpur'] },
  { name: 'Haryana', type: 'State', cities: ['Gurugram', 'Faridabad', 'Panipat', 'Ambala', 'Yamunanagar', 'Rohtak', 'Hisar', 'Karnal', 'Sonipat', 'Panchkula', 'Bhiwani', 'Sirsa', 'Bahadurgarh', 'Jind', 'Thanesar', 'Kaithal', 'Rewari', 'Palwal'] },
  { name: 'Himachal Pradesh', type: 'State', cities: ['Shimla', 'Dharamshala', 'Solan', 'Mandi', 'Kullu', 'Manali', 'Baddi', 'Palampur', 'Hamirpur', 'Una', 'Bilaspur', 'Chamba', 'Nahan', 'Kangra'] },
  { name: 'Jharkhand', type: 'State', cities: ['Ranchi', 'Jamshedpur', 'Dhanbad', 'Bokaro Steel City', 'Deoghar', 'Hazaribagh', 'Giridih', 'Ramgarh', 'Phusro', 'Medininagar', 'Chaibasa', 'Dumka'] },
  { name: 'Karnataka', type: 'State', cities: ['Bengaluru', 'Mysuru', 'Mangaluru', 'Hubballi', 'Dharwad', 'Belagavi', 'Kalaburagi', 'Davanagere', 'Ballari', 'Vijayapura', 'Shivamogga', 'Tumakuru', 'Raichur', 'Bidar', 'Hosapete', 'Udupi', 'Hassan', 'Mandya', 'Chitradurga', 'Kolar'] },
  { name: 'Kerala', type: 'State', cities: ['Thiruvananthapuram', 'Kochi', 'Kozhikode', 'Thrissur', 'Kollam', 'Kannur', 'Alappuzha', 'Palakkad', 'Kottayam', 'Malappuram', 'Kasaragod', 'Pathanamthitta', 'Idukki', 'Wayanad'] },
  { name: 'Madhya Pradesh', type: 'State', cities: ['Indore', 'Bhopal', 'Jabalpur', 'Gwalior', 'Ujjain', 'Sagar', 'Dewas', 'Satna', 'Ratlam', 'Rewa', 'Murwara', 'Singrauli', 'Burhanpur', 'Khandwa', 'Bhind', 'Chhindwara', 'Guna', 'Shivpuri', 'Vidisha'] },
  { name: 'Maharashtra', type: 'State', cities: ['Mumbai', 'Pune', 'Nagpur', 'Thane', 'Nashik', 'Aurangabad', 'Solapur', 'Kalyan-Dombivli', 'Vasai-Virar', 'Navi Mumbai', 'Kolhapur', 'Amravati', 'Malegaon', 'Sangli', 'Jalgaon', 'Akola', 'Latur', 'Dhule', 'Ahmednagar', 'Chandrapur', 'Parbhani', 'Nanded', 'Ichalkaranji', 'Satara', 'Ratnagiri'] },
  { name: 'Manipur', type: 'State', cities: ['Imphal', 'Thoubal', 'Kakching', 'Bishnupur', 'Churachandpur', 'Ukhrul', 'Senapati', 'Tamenglong'] },
  { name: 'Meghalaya', type: 'State', cities: ['Shillong', 'Tura', 'Jowai', 'Nongstoin', 'Baghmara', 'Williamnagar', 'Nongpoh', 'Resubelpara'] },
  { name: 'Mizoram', type: 'State', cities: ['Aizawl', 'Lunglei', 'Champhai', 'Serchhip', 'Kolasib', 'Lawngtlai', 'Saiha', 'Mamit'] },
  { name: 'Nagaland', type: 'State', cities: ['Kohima', 'Dimapur', 'Mokokchung', 'Tuensang', 'Wokha', 'Zunheboto', 'Mon', 'Phek'] },
  { name: 'Odisha', type: 'State', cities: ['Bhubaneswar', 'Cuttack', 'Rourkela', 'Berhampur', 'Sambalpur', 'Puri', 'Balasore', 'Bhadrak', 'Baripada', 'Jharsuguda', 'Jeypore', 'Bargarh', 'Angul', 'Paradip'] },
  { name: 'Punjab', type: 'State', cities: ['Ludhiana', 'Amritsar', 'Jalandhar', 'Patiala', 'Bathinda', 'Mohali', 'Hoshiarpur', 'Pathankot', 'Moga', 'Batala', 'Abohar', 'Malerkotla', 'Khanna', 'Phagwara', 'Muktsar', 'Firozpur', 'Kapurthala', 'Sangrur'] },
  { name: 'Rajasthan', type: 'State', cities: ['Jaipur', 'Jodhpur', 'Kota', 'Bikaner', 'Ajmer', 'Udaipur', 'Bhilwara', 'Alwar', 'Bharatpur', 'Sikar', 'Pali', 'Sri Ganganagar', 'Tonk', 'Kishangarh', 'Beawar', 'Hanumangarh', 'Dhaulpur', 'Chittorgarh', 'Barmer', 'Jhunjhunu'] },
  { name: 'Sikkim', type: 'State', cities: ['Gangtok', 'Namchi', 'Gyalshing', 'Mangan', 'Rangpo', 'Singtam', 'Jorethang', 'Pakyong'] },
  { name: 'Tamil Nadu', type: 'State', cities: ['Chennai', 'Coimbatore', 'Madurai', 'Tiruchirappalli', 'Salem', 'Tirunelveli', 'Tiruppur', 'Vellore', 'Erode', 'Thoothukudi', 'Dindigul', 'Thanjavur', 'Ranipet', 'Sivakasi', 'Karur', 'Udhagamandalam', 'Hosur', 'Nagercoil', 'Kancheepuram', 'Kumbakonam', 'Cuddalore'] },
  { name: 'Telangana', type: 'State', cities: ['Hyderabad', 'Warangal', 'Nizamabad', 'Karimnagar', 'Khammam', 'Ramagundam', 'Mahbubnagar', 'Nalgonda', 'Adilabad', 'Suryapet', 'Miryalaguda', 'Siddipet', 'Secunderabad', 'Mancherial'] },
  { name: 'Tripura', type: 'State', cities: ['Agartala', 'Udaipur', 'Dharmanagar', 'Kailashahar', 'Belonia', 'Khowai', 'Ambassa', 'Sabroom'] },
  { name: 'Uttar Pradesh', type: 'State', cities: ['Lucknow', 'Kanpur', 'Ghaziabad', 'Agra', 'Varanasi', 'Meerut', 'Prayagraj', 'Bareilly', 'Aligarh', 'Moradabad', 'Saharanpur', 'Gorakhpur', 'Noida', 'Greater Noida', 'Firozabad', 'Jhansi', 'Muzaffarnagar', 'Mathura', 'Ayodhya', 'Rampur', 'Shahjahanpur', 'Farrukhabad', 'Mau', 'Hapur', 'Etawah', 'Mirzapur', 'Bulandshahr', 'Sambhal', 'Amroha', 'Hardoi', 'Fatehpur', 'Raebareli', 'Orai', 'Sitapur', 'Bahraich', 'Unnao', 'Jaunpur', 'Lakhimpur', 'Hathras', 'Banda', 'Pilibhit', 'Barabanki', 'Basti', 'Gonda', 'Azamgarh', 'Sultanpur', 'Deoria', 'Ballia'] },
  { name: 'Uttarakhand', type: 'State', cities: ['Dehradun', 'Haridwar', 'Roorkee', 'Haldwani', 'Rudrapur', 'Kashipur', 'Rishikesh', 'Nainital', 'Almora', 'Pithoragarh', 'Mussoorie', 'Kotdwar'] },
  { name: 'West Bengal', type: 'State', cities: ['Kolkata', 'Howrah', 'Asansol', 'Siliguri', 'Durgapur', 'Bardhaman', 'Malda', 'Baharampur', 'Habra', 'Kharagpur', 'Shantipur', 'Dankuni', 'Haldia', 'Krishnanagar', 'Jalpaiguri', 'Balurghat', 'Bankura', 'Purulia', 'Darjeeling', 'Cooch Behar', 'Medinipur'] },
  { name: 'Andaman and Nicobar Islands', type: 'Union Territory', cities: ['Port Blair', 'Garacharma', 'Bambooflat', 'Prothrapur', 'Diglipur', 'Mayabunder', 'Rangat', 'Car Nicobar'] },
  { name: 'Chandigarh', type: 'Union Territory', cities: ['Chandigarh'] },
  { name: 'Dadra and Nagar Haveli and Daman and Diu', type: 'Union Territory', cities: ['Daman', 'Diu', 'Silvassa', 'Amli', 'Naroli'] },
  { name: 'Delhi', type: 'Union Territory', cities: ['New Delhi', 'Delhi', 'Dwarka', 'Rohini', 'Janakpuri', 'Laxmi Nagar', 'Saket', 'Karol Bagh', 'Shahdara', 'Narela', 'Najafgarh', 'Mayur Vihar'] },
  { name: 'Jammu and Kashmir', type: 'Union Territory', cities: ['Srinagar', 'Jammu', 'Anantnag', 'Baramulla', 'Sopore', 'Kathua', 'Udhampur', 'Punch', 'Rajouri', 'Kupwara', 'Pulwama', 'Budgam'] },
  { name: 'Ladakh', type: 'Union Territory', cities: ['Leh', 'Kargil', 'Diskit', 'Padum', 'Nyoma'] },
  { name: 'Lakshadweep', type: 'Union Territory', cities: ['Kavaratti', 'Agatti', 'Amini', 'Andrott', 'Minicoy', 'Kalpeni'] },
  { name: 'Puducherry', type: 'Union Territory', cities: ['Puducherry', 'Karaikal', 'Mahe', 'Yanam', 'Ozhukarai'] },
];

export const INDIA_STATE_NAMES = INDIA_REGIONS.map((region) => region.name);

export function citiesForState(state?: string | null): string[] {
  return INDIA_REGIONS.find((region) => region.name === state)?.cities ?? [];
}

export function isValidStateCity(state?: string | null, city?: string | null): boolean {
  if (!state && !city) return true;
  if (state && !INDIA_STATE_NAMES.includes(state)) return false;
  if (!city) return true;
  return state ? citiesForState(state).includes(city) : INDIA_REGIONS.some((region) => region.cities.includes(city));
}
